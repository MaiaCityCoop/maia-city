// G (I-168) The memory detail card opens with its date and its words, with no drawn figure: no
// specimen, no canvas, no key to read one. The drawing code only it used is gone from the tree.
import { expect, test } from 'bun:test';
import { existsSync, readFileSync } from 'node:fs';

const at = (f: string) => new URL(`../${f}`, import.meta.url);
const pane = readFileSync(at('src/lib/BrainDetail.svelte'), 'utf8');
const markup = pane.slice(pane.indexOf('</script>'));

test('the card draws no figure', () => {
	expect(pane).not.toMatch(/BrainSpecimen|brain-specimen|<canvas|How to read the figure/);
});

test('the card opens with the date, then the words', () => {
	const date = markup.indexOf('b.rowMeta(');
	const words = markup.indexOf('class="words"');
	expect(date).toBeGreaterThan(-1);
	expect(words).toBeGreaterThan(date);
	// nothing but the header and an error line stands between the date and the words
	const between = markup.slice(date, words);
	expect(between).not.toMatch(/<[A-Z]\w*[\s/>]/);
});

test('the drawing code only the card used is deleted', () => {
	for (const f of ['src/lib/BrainSpecimen.svelte', 'src/lib/brain-specimen.ts'])
		expect(existsSync(at(f))).toBe(false);
});
