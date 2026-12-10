/** I-365: the hexagon shapes of the landing and its buttons, drawn in one place. */

/** A closed polygon with every corner rounded by k px (a quadratic curve through the corner). */
export function roundedPoly(pts: number[][], k: number): string {
	const along = (p: number[], q: number[]) => {
		const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
		const t = Math.min(k / len, 0.5);
		return `${(p[0] + (q[0] - p[0]) * t).toFixed(2)} ${(p[1] + (q[1] - p[1]) * t).toFixed(2)}`;
	};
	return (
		pts
			.map((p, i) => {
				const prev = pts[(i + pts.length - 1) % pts.length];
				const next = pts[(i + 1) % pts.length];
				return `${i ? 'L' : 'M'}${along(p, prev)} Q${p[0].toFixed(2)} ${p[1].toFixed(2)} ${along(p, next)}`;
			})
			.join(' ') + ' Z'
	);
}

/**
 * A long hexagon in a w x h box, flat side up and down, `inset` px in from the box's edges (the
 * gap a grid tile keeps to its neighbours; the vertical inset is the same gap measured across
 * the 60 degree edge). The ends keep the hexagon's 60 degree points at any width; only the
 * straight middle stretches. Points go: left, top left, top right, right, bottom right, bottom
 * left.
 */
export function hexButtonPoints(w: number, h: number, inset = 0): number[][] {
	const half = h / 2 - (inset * Math.sqrt(3)) / 2;
	const left = inset;
	const right = w - inset;
	const shoulder = half / Math.sqrt(3);
	const mid = h / 2;
	return [
		[left, mid],
		[left + shoulder, mid - half],
		[right - shoulder, mid - half],
		[right, mid],
		[right - shoulder, mid + half],
		[left + shoulder, mid + half]
	];
}
