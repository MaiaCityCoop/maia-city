// G (I-118) Every card fits the screen and its text wraps. Samuel, 2026-12-08 on an iPhone, after
// I-104: the intent page's Goal, Research and Trace cards were wider than the screen, their text
// and the Collapse button cut off (I-104's container clips instead of panning, so the page no
// longer showed it), and the Touches list ran together as one paragraph. The fix sits in the
// shared container: its layout boxes may shrink and long words, paths and code names wrap; a
// code block scrolls inside its own box; agent text keeps its line breaks. The e2e run checks, at
// 390 and 320 px with long unbroken text on an intent, that nothing reaches past the right edge.
import { expect, test } from 'bun:test';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { compile } from 'svelte/compiler';
import { render } from 'svelte/server';

const root = new URL('../', import.meta.url).pathname;
const read = (path: string) => readFileSync(join(root, path), 'utf8');
const style = (src: string) => src.slice(src.indexOf('<style>'));

/** A component compiled from its own source and rendered on the server. */
async function component(path: string) {
	const { js } = compile(read(path), { generate: 'server', filename: path.split('/').pop() });
	const dir = join(root, 'node_modules/.cache/gate-intent-page-fits');
	mkdirSync(dir, { recursive: true });
	const file = join(dir, `${path.replace(/\W/g, '_')}-${process.pid}.js`);
	writeFileSync(file, js.code);
	return (await import(file)).default;
}

test('agent text keeps its line breaks: a Touches list is one file per line', async () => {
	const Markdown = await component('src/lib/Markdown.svelte');
	const html = render(Markdown, {
		props: { text: '## Touches\nsrc/lib/IntentDetail.svelte\nsrc/routes/+layout.svelte' }
	}).body;
	expect(html).toMatch(/IntentDetail\.svelte<br\s*\/?>\s*src\/routes\/\+layout\.svelte/);
});

test('the shared container lets its boxes shrink and wraps long words', () => {
	const css = style(read('src/routes/+layout.svelte'));
	expect(css).toMatch(/\n\t\.page \{[^}]*overflow-wrap:\s*anywhere/);
	// Zero specificity, so a component can still give one of its boxes a minimum width.
	expect(css).toMatch(/:global\(\s*:where\([^)]*main div[^)]*\)\s*\)\s*\{[^}]*min-width:\s*0/);
});

test('code blocks scroll inside their own box', () => {
	const css = style(read('src/lib/Markdown.svelte'));
	expect(css).toMatch(/\.md :global\(pre\)\s*\{[^}]*max-width:\s*100%[^}]*overflow-x:\s*auto/);
});

test('the e2e run checks every element of the intent page at 390 and 320 px', () => {
	const e2e = read('e2e/board.spec.ts');
	expect(e2e).toContain('for (const width of [390, 320])');
	expect(e2e).toContain('r.right > innerWidth');
	expect(e2e).toContain(`await fits(\`intent page at \${width}\`)`);
});
