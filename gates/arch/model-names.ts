// I-182 (rule 58 of I-175): api/config.ts is the model registry. Counts string literals in api,
// scripts, mods and src outside api/config.ts that name a model (a family such as qwen, llama,
// gpt-, claude-opus|sonnet|haiku, gemini, mistral, deepseek, gemma, glm-, whisper, or a text-embedding model).
// Read config.ai or config.embed instead. Must be 0.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const walk = (dir: string): string[] => {
	try {
		return readdirSync(dir).flatMap((f) => {
			if (f === 'node_modules' || f.startsWith('.')) return [];
			const p = join(dir, f);
			return statSync(p).isDirectory() ? walk(p) : [p];
		});
	} catch {
		return []; // a folder this checkout does not have names no model
	}
};

const MODEL =
	/(['"`])(?:(?!\1)[^\n\\]|\\.)*\b(?:qwen\d|llama|gpt-\d|gpt-4o|claude-(?:opus|sonnet|haiku|fable|instant|\d)|gemini-|mistral|deepseek|gemma-|glm-\d|whisper|text-embedding)(?:(?!\1)[^\n\\]|\\.)*\1/gi;
/** Comments may name a model to explain a choice; only code counts. */
const code = (src: string) =>
	src
		.replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, ' '))
		.replace(/(^|\s)\/\/.*$/gm, '$1');

let count = 0;
for (const f of ['api', 'scripts', 'mods', 'src'].flatMap(walk)) {
	const path = f.replaceAll('\\', '/');
	if (!/\.(ts|svelte)$/.test(path) || path.endsWith('.test.ts') || path === 'api/config.ts')
		continue;
	const src = code(readFileSync(f, 'utf8'));
	for (const m of src.matchAll(MODEL)) {
		count++;
		console.error(
			`${path}:${src.slice(0, m.index).split('\n').length} names a model (${m[0]}) outside api/config.ts: read config.ai or config.embed (rule 58, I-182).`
		);
	}
}
console.log(count);
