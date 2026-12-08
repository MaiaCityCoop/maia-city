// G (I-118) Every card fits the screen and its text wraps. Samuel, 2026-12-08 on an iPhone, after
// I-104: the intent page's Goal, Research and Trace cards were wider than the screen, their text
// and the Collapse button cut off (I-104's container clips instead of panning, so the page no
// longer showed it), and the Touches list ran together as one paragraph. The fix sits in the
// shared container: its layout boxes may shrink and long words, paths and code names wrap; a
// code block scrolls inside its own box; agent text keeps its line breaks. The e2e run checks, at
// 390 and 320 px with long unbroken text on an intent, that nothing reaches past the right edge.
import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { markdown } from '../src/lib/markdown';

const root = new URL('../', import.meta.url).pathname;
const read = (path: string) => readFileSync(join(root, path), 'utf8');
const style = (src: string) => src.slice(src.indexOf('<style>'));

test('agent text keeps its line breaks: a Touches list is one file per line', () => {
	const html = markdown('## Touches\nsrc/lib/IntentDetail.svelte\nsrc/routes/+layout.svelte');
	expect(html).toMatch(/IntentDetail\.svelte<br\s*\/?>\s*src\/routes\/\+layout\.svelte/);
	// The component renders through it, so the board shows what this checks.
	expect(read('src/lib/Markdown.svelte')).toMatch(/markdown\(text\)/);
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
