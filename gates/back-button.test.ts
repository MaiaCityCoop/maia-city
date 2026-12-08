// I-119: back is one round button at the bottom left, and the nav pill sits lower.
import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { BACK } from '../src/lib/back';

const read = (f: string) => readFileSync(`src/${f}`, 'utf8');

test('one back button, in the pill style, on every detail view', () => {
	const button = read('lib/BackButton.svelte');
	expect(button).toContain('aria-label={BACK[to]}');
	for (const line of [
		'position: fixed',
		'bottom: 0.5rem',
		'margin-bottom: var(--pill-safe)',
		'height: var(--pill-height)',
		'box-shadow: var(--shadow)',
		'color-mix(in srgb, var(--card) 80%, transparent)'
	])
		expect(button).toContain(line);
	for (const view of ['IntentDetail', 'ResourceView', 'GateView', 'GateLibrary', 'BrainView']) {
		const source = read(`lib/${view}.svelte`);
		expect(source).toContain('<BackButton to=');
		expect(source).not.toContain('class="back"');
	}
	expect(Object.values(BACK).every((label) => label.startsWith('Back to '))).toBe(true);
});

test('the pill sits low, above the safe area, and the browser test measures it', () => {
	const layout = read('routes/+layout.svelte');
	expect(layout).toContain('--pill-safe: max(0px, calc(env(safe-area-inset-bottom) - 1rem))');
	expect(read('app.html')).toContain('viewport-fit=cover');
	expect(read('lib/NavPill.svelte')).toContain(
		'bottom: 0.5rem;\n\t\tmargin-bottom: var(--pill-safe)'
	);
	expect(readFileSync('e2e/board.spec.ts', 'utf8')).toContain('back button at 320');
});
