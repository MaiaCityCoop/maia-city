// I-365: one hexagon button. The landing's waitlist button and the waitlist dialog's buttons are
// one component, src/lib/HexButton.svelte, drawing one shape from src/lib/hex.ts: the ends keep
// the 60 degree hexagon points at any width and the straight middle stretches. No second copy of
// the shape (roundedPoly lives once), no pill buttons left in the dialog, and the dialog's name
// field keeps its full height on phones (no `flex: 1` along a column, which squashed it to its
// content).
import { expect, test } from 'bun:test';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { hexButtonPoints } from '../src/lib/hex';

const read = (p: string) => readFileSync(p, 'utf8');

function files(dir: string): string[] {
	return readdirSync(dir).flatMap((f) => {
		const p = join(dir, f);
		return statSync(p).isDirectory() ? files(p) : [p];
	});
}

test('the shape is drawn in one place: roundedPoly and the button path live in hex.ts', () => {
	const defs = files('src').filter((f) => /function roundedPoly|roundedPoly\s*=/.test(read(f)));
	expect(defs).toEqual(['src/lib/hex.ts']);
	const button = read('src/lib/HexButton.svelte');
	expect(button).toMatch(/from '\.\/hex'/);
	expect(button).toContain('hexButtonPoints');
	expect(read('src/lib/Landing.svelte')).not.toMatch(/ctaPath|cta-shape/);
});

test('the ends keep the 60 degree points at any width; the middle stretches', () => {
	for (const [w, h, inset] of [
		[256, 55.43, 2.5],
		[343, 54, 0],
		[600, 54, 0]
	]) {
		const pts = hexButtonPoints(w, h, inset);
		expect(pts).toHaveLength(6);
		const [left, topL, topR, right, botR, botL] = pts;
		expect(left[0]).toBeCloseTo(inset);
		expect(right[0]).toBeCloseTo(w - inset);
		expect(left[1]).toBeCloseTo(h / 2);
		expect(topL[1]).toBeCloseTo(topR[1]);
		expect(botL[1]).toBeCloseTo(botR[1]);
		// each end edge rises at 60 degrees
		const angle = (p: number[], q: number[]) =>
			(Math.atan2(Math.abs(q[1] - p[1]), Math.abs(q[0] - p[0])) * 180) / Math.PI;
		for (const [p, q] of [
			[left, topL],
			[left, botL],
			[right, topR],
			[right, botR]
		])
			expect(angle(p, q)).toBeCloseTo(60);
	}
});

test('the landing and every dialog button use HexButton; the dialog has no pill button', () => {
	const landing = read('src/lib/Landing.svelte');
	expect(landing).toMatch(/<HexButton[^>]*\bripple\b/);
	const auth = read('src/lib/Auth.svelte');
	expect(auth).not.toMatch(/<button\b/);
	expect(auth.match(/<HexButton\b/g)?.length).toBe(3);
	expect(auth).toMatch(/<HexButton[^>]*variant="secondary"/);
});

test('the name field keeps its full height on phones', () => {
	const auth = read('src/lib/Auth.svelte');
	const input = auth.match(/\n\tinput \{([^}]*)\}/)?.[1] ?? '';
	expect(input).toContain('height: 54px');
	expect(input).not.toMatch(/\bflex:\s*1\b/);
	expect(input).toContain('width: 100%');
});
