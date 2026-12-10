// I-311 (slice I-330): the one way a measure in gates/arch reads the repository. Files are listed
// once, from what git tracks (the gates workspace also holds sources written from live, which no
// measure counts), each file is read once, and a measure prints its findings and count through
// report(). Not a gate by itself. A throwaway tree outside git (a measure's own test) is walked.
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync, statSync } from 'node:fs';

const isFile = (path: string) => {
	try {
		return statSync(path).isFile();
	} catch {
		return false; // listed but not in this checkout (deleted, sparse)
	}
};

/** Every file under dir, for a tree git does not hold. */
const walk = (dir: string): string[] =>
	readdirSync(dir).flatMap((f) => {
		if (f === 'node_modules' || f === '.git') return [];
		const p = dir === '.' ? f : `${dir}/${f}`;
		return statSync(p).isDirectory() ? walk(p) : [p];
	});

const list = (): string[] => {
	try {
		return execFileSync('git', ['ls-files', '-z'], {
			encoding: 'utf8',
			stdio: ['ignore', 'pipe', 'ignore'],
			maxBuffer: 64 * 1024 * 1024
		})
			.split('\0')
			.filter((f) => f && isFile(f));
	} catch {
		return walk('.'); // not a git work tree: a measure's test planted these files
	}
};

let all: string[] | undefined;
/** Every file git tracks that this checkout has, in git's order. */
export const tracked = () => (all ??= list());

/** Below a root, a folder or file whose name starts with a dot, or node_modules, is not read. */
const under = (path: string, root: string) =>
	path === root ||
	(path.startsWith(`${root}/`) &&
		!path
			.slice(root.length + 1)
			.split('/')
			.some((p) => p.startsWith('.') || p === 'node_modules'));

/** The tracked files in these folders (or these files themselves). */
export const files = (...roots: string[]) =>
	tracked().filter((f) => roots.some((r) => under(f, r)));

const texts = new Map<string, string>();
/** A file's text, read once; '' when this checkout does not have it. */
export const text = (path: string) => {
	let t = texts.get(path);
	if (t === undefined) {
		try {
			t = readFileSync(path, 'utf8');
		} catch {
			t = '';
		}
		texts.set(path, t);
	}
	return t;
};

/** The text with its comments blanked, so only code is matched and offsets keep their line. */
export const code = (src: string) =>
	src
		.replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, ' '))
		.replace(/(^|\s)\/\/.*$/gm, '$1');

/** The 1-based line an offset of the text sits on. */
export const lineOf = (src: string) => {
	const starts = [0];
	for (let i = 0; i < src.length; i++) if (src[i] === '\n') starts.push(i + 1);
	return (offset: number) => {
		let lo = 0;
		let hi = starts.length - 1;
		while (lo < hi) {
			const mid = (lo + hi + 1) >> 1;
			if (starts[mid]! <= offset) lo = mid;
			else hi = mid - 1;
		}
		return lo + 1;
	};
};

/** Prints each finding on stderr and the count on stdout (the judge reads it). */
export const report = (findings: readonly string[]) => {
	for (const f of findings) console.error(f);
	console.log(findings.length);
};

/**
 * I-331: the measures of one shape, a pattern that may appear only in its allowed files. A row
 * reads the files below `in` whose name matches `ext` (tests, *.test.ts, never), leaves out the
 * `allowed` files (a path, or a folder ending in /) and counts each shape: once per code line it
 * matches (a line starting // or * is a comment), or, with `matches`, once per match in the file's
 * code (comments blanked). A finding is `path:line ` and the shape's words; a function of the
 * match gets the matched text. Each row has its gate file, gates/arch/<name>.ts, that runs
 * outside('<name>'): the gate keeps its name and spec.path, and its rule's words stay there.
 */
type Outside = {
	in: readonly string[];
	ext: RegExp;
	allowed?: readonly string[];
	matches?: true;
	shapes: readonly (readonly [RegExp, string | ((match: string) => string)])[];
};

export const OUTSIDE = {
	'dynamic-code': {
		in: ['api', 'src', 'scripts', 'mods', 'db'],
		ext: /\.(ts|svelte|js|mjs)$/,
		shapes: [
			[
				/(?<![\w.$])eval\s*\(/,
				'eval() runs text as code: call a function instead (rule 23, I-175).'
			],
			[
				/\bnew\s+Function\s*\(|(?<![\w.$])Function\s*\(\s*['"`]/,
				'new Function() runs text as code: call a function instead (rule 23, I-175).'
			],
			[
				/\b(?:setTimeout|setInterval)\s*\(\s*['"`]/,
				'a timer given a string runs text as code: call a function instead (rule 23, I-175).'
			],
			[
				/\bfrom\s+['"](?:node:)?vm['"]|\brunIn(?:New|This)?Context\s*\(|\bnew\s+Script\s*\(/,
				'node:vm runs text as code: call a function instead (rule 23, I-175).'
			]
		]
	},
	'egress-outside-gateway': {
		in: ['api'],
		ext: /\.ts$/,
		allowed: ['api/services/transport.ts'],
		shapes: (
			[
				['fetch', /(?:^|[^\w.$])fetch\s*\(|\bglobalThis\.fetch\s*\(/],
				['node http', /\bhttps?\.(?:request|get)\s*\(|from\s+['"](?:node:)?https?['"]/],
				['WebSocket', /\bnew\s+WebSocket\s*\(/]
			] as const
		).map(
			([what, re]) =>
				[
					re,
					`calls ${what} around the transport: use egress(service, url, init) from api/services/transport.ts and declare the service in api/services/registry.ts (I-191).`
				] as const
		)
	},
	'env-outside-config': {
		in: ['api', 'src'],
		ext: /\.(ts|svelte)$/,
		allowed: ['api/config.ts', 'src/env.ts', 'api/dev.ts', 'api/local.ts'],
		shapes: [
			[
				/\b(?:process\.env|Bun\.env|import\.meta\.env)\b/,
				'reads the environment: add it to api/config.ts and read config instead (rule 21, I-175).'
			]
		]
	},
	'llm-outside-gateway': {
		in: ['api', 'scripts', 'mods', 'src'],
		ext: /\.(ts|svelte)$/,
		allowed: ['api/ai.ts'],
		matches: true,
		shapes: (
			[
				[
					/\.(chat\.completions|embeddings|audio\.transcriptions|responses)\.create\b/,
					'a model client call'
				],
				[
					/['"`][^'"`\n]*\/(chat\/completions|embeddings|audio\/transcriptions)\b/,
					'a model endpoint'
				],
				[/\bconnectAci\b|\baci\.fetch\b/, 'an attested connection of its own'],
				[/\.chat\(\s*\{/, "a gateway's chat called directly"]
			] as const
		).map(
			([re, what]) =>
				[
					re,
					`makes ${what} outside api/ai.ts: use ask() or the gateway functions of api/ai.ts (rule 52, I-182).`
				] as const
		)
	},
	'model-names': {
		in: ['api', 'scripts', 'mods', 'src'],
		ext: /\.(ts|svelte)$/,
		allowed: ['api/config.ts'],
		matches: true,
		shapes: [
			[
				/(['"`])(?:(?!\1)[^\n\\]|\\.)*\b(?:qwen\d|llama|gpt-\d|gpt-4o|claude-(?:opus|sonnet|haiku|fable|instant|\d)|gemini-|mistral|deepseek|gemma-|glm-\d|whisper|text-embedding)(?:(?!\1)[^\n\\]|\\.)*\1/i,
				(m) =>
					`names a model (${m}) outside api/config.ts: read config.ai or config.embed (rule 58, I-182).`
			]
		]
	},
	'route-logic': {
		in: ['api/routes'],
		ext: /\.ts$/,
		shapes: (
			[
				['SQL', /\b(?:SELECT\s+[\w*]|INSERT\s+INTO\b|UPDATE\s+\w+\s+SET\b|DELETE\s+FROM\b)/i],
				['a database handle', /\bgetAdapters\s*\(|\.db\b|\.query\s*\(|\btx\s*\(/],
				['the adapters', /from\s*['"][./]*adapters(?:\/[^'"]*)?['"]/]
			] as const
		).map(
			([what, re]) =>
				[
					re,
					`a route reaches ${what}: move the work into an op and call it from the route (I-183).`
				] as const
		)
	},
	'select-star': {
		in: ['api'],
		ext: /\.ts$/,
		shapes: [
			[
				/\bSELECT\s+\*\s+FROM\s+(?!\()|\bSELECT\s+(?:DISTINCT\s+)?(?:[^'`;]*?,\s*)?[a-z_]\w*\.\*/i,
				'selects * from a table: name the columns, or a constant that names them (rule 10, I-175).'
			]
		]
	},
	'sync-fs-in-api': {
		in: ['api'],
		ext: /\.ts$/,
		allowed: [
			'api/dev.ts',
			'api/local.ts',
			'api/migrate.ts',
			'api/reset-env.ts',
			'api/adapters/pglite.ts'
		],
		shapes: [
			[
				/\b(?:readFile|writeFile|appendFile|exists|readdir|stat|lstat|mkdir|mkdtemp|rm|rmdir|unlink|copyFile|rename|open|access|realpath|chmod|truncate)Sync\s*\(/,
				'blocks on the disk while serving: use node:fs/promises or Bun.file (rule 15, I-175).'
			]
		]
	},
	'thrown-non-errors': {
		in: ['api', 'scripts', 'mods', 'src'],
		ext: /\.(ts|tsx|svelte|mjs)$/,
		shapes: [
			[
				/\bthrow\s+(?:['"`]|-?\d|\{|\[|null\b|undefined\b|true\b|false\b)/,
				'throws something that is not an Error: throw new OpError(status, code) for the caller, or new Error(message) for a fault (rule 31, I-175).'
			]
		]
	},
	'unbounded-concurrency': {
		in: ['api', 'scripts'],
		ext: /\.(ts|mjs)$/,
		shapes: [
			[
				/Promise\.all(?:Settled)?\(\s*[\w.$[\]()]+\.map\(\s*async\b/,
				'starts one promise per item, all at once: run them in fixed-size batches, or one statement for the set (rule 13, I-175).'
			]
		]
	},
	'unstructured-logs': {
		in: ['api'],
		ext: /\.ts$/,
		allowed: ['api/log.ts', 'api/dev.ts', 'api/local.ts', 'api/migrate.ts', 'api/reset-env.ts'],
		shapes: [
			[
				/\bconsole\.(?:log|info|warn|error|debug|trace)\s*\(/,
				"logs with console: use log(level, 'area.event', { fields }) from api/log.ts (rule 32, I-175)."
			]
		]
	},
	'unversioned-prompts': {
		in: ['api', 'scripts', 'mods', 'src'],
		ext: /\.(ts|svelte)$/,
		allowed: ['api/ai.ts'],
		matches: true,
		shapes: [
			[
				/\brole\s*:\s*['"`]system['"`]/,
				'writes a system prompt outside api/ai.ts: define it in api/prompts.ts with an id and version and pass it to ask() (rule 57, I-182).'
			]
		]
	}
} satisfies Record<string, Outside>;

const say = (words: string | ((match: string) => string), match: string) =>
	typeof words === 'string' ? words : words(match);

/** Runs a row of OUTSIDE and reports what it found. */
export const outside = (name: keyof typeof OUTSIDE) => {
	const row: Outside = OUTSIDE[name];
	const allowed = (path: string) =>
		row.allowed?.some((a) => (a.endsWith('/') ? path.startsWith(a) : path === a)) ?? false;
	const found: string[] = [];
	for (const path of files(...row.in)) {
		if (!row.ext.test(path) || path.endsWith('.test.ts') || allowed(path)) continue;
		if (row.matches) {
			const src = code(text(path));
			const line = lineOf(src);
			for (const [re, words] of row.shapes)
				for (const m of src.matchAll(new RegExp(re.source, `${re.flags}g`)))
					found.push(`${path}:${line(m.index)} ${say(words, m[0])}`);
			continue;
		}
		text(path)
			.split('\n')
			.forEach((l, i) => {
				const t = l.trim();
				if (t.startsWith('//') || t.startsWith('*')) return;
				for (const [re, words] of row.shapes)
					if (re.test(t)) found.push(`${path}:${i + 1} ${say(words, t)}`);
			});
	}
	report(found);
};
