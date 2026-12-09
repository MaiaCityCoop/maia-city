// I-182 (rule 52 of I-175): api/ai.ts is the only file that talks to a model, and ask() the only
// way to chat. Counts, in api, scripts, mods and src outside api/ai.ts: OpenAI-style client calls
// (chat.completions, embeddings.create, audio.transcriptions), model endpoint paths
// (/chat/completions, /embeddings, /audio/transcriptions), an attested connection of its own
// (connectAci, aci.fetch) and a gateway's .chat({ ... }) called directly. Call ask(), or the
// embeddings and transcription functions of api/ai.ts, instead. Must be 0.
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
		return []; // a folder this checkout does not have holds no model call
	}
};

const SHAPES: [RegExp, string][] = [
	[
		/\.(chat\.completions|embeddings|audio\.transcriptions|responses)\.create\b/g,
		'a model client call'
	],
	[/['"`][^'"`\n]*\/(chat\/completions|embeddings|audio\/transcriptions)\b/g, 'a model endpoint'],
	[/\bconnectAci\b|\baci\.fetch\b/g, 'an attested connection of its own'],
	[/\.chat\(\s*\{/g, "a gateway's chat called directly"]
];
/** Comments name these calls to explain them; only code counts. */
const code = (src: string) =>
	src
		.replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, ' '))
		.replace(/(^|\s)\/\/.*$/gm, '$1');

let count = 0;
for (const f of ['api', 'scripts', 'mods', 'src'].flatMap(walk)) {
	const path = f.replaceAll('\\', '/');
	if (!/\.(ts|svelte)$/.test(path) || path.endsWith('.test.ts') || path === 'api/ai.ts') continue;
	const src = code(readFileSync(f, 'utf8'));
	for (const [re, what] of SHAPES)
		for (const m of src.matchAll(re)) {
			count++;
			console.error(
				`${path}:${src.slice(0, m.index).split('\n').length} makes ${what} outside api/ai.ts: use ask() or the gateway functions of api/ai.ts (rule 52, I-182).`
			);
		}
}
console.log(count);
