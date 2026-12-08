// I-145: one memory drawn as a natural-history plate draws a one-celled animal, after the
// herbarium in the Mnemos companion (written here from its description, no shared code). Every
// part that varies is a measure: the shell's radius is strength (a lesson round, an experience a
// drop with a front), the granules are as many as it is strong, the nucleolus as large as it is
// settled, one ring for each doubling of its recalls, the corona's threads as long as it is easy
// to reach. One spine per link, evenly spaced, as long as the link is strong: barred where it
// supports, barbed where it contradicts. A stalk joins an experience to the lesson it was
// distilled into. A memory gone quiet is a dashed, hollow shell. Where a granule sits and how a
// thread bends are the engraver's, fixed per memory, never data.

export type SpecimenMemory = {
	id: string;
	lesson: boolean;
	state: string;
	strength: number;
	stability: number;
	accessibility: number;
	access_count: number;
};
export type SpecimenLink = {
	id: string;
	relation: string;
	weight: number;
	direction: 'out' | 'in';
	partner?: SpecimenMemory;
};
export type Mark = 'plain' | 'barred' | 'barbed';
export type Spine = { id: string; mark: Mark; weight: number; length: number; angle: number };
export type Stalk = { id: string; angle: number; partner: SpecimenMemory | null };
export type Shape = {
	round: boolean;
	dashed: boolean;
	/** The shell's radius in units of the plate's scale: the memory's strength. */
	shell: number;
	rings: number;
	granules: number;
	/** The nucleolus's radius, in units of the shell's. */
	nucleolus: number;
	/** How far the corona's threads reach, in units of the shell's radius. */
	corona: number;
	spines: Spine[];
	stalks: Stalk[];
	/** The engraver's hand: granule places [x, y, size], thread lengths and bends. */
	dots: [number, number, number][];
	threads: { len: number; bend: number }[];
};

const TAU = Math.PI * 2;
const GOLD = Math.PI * (3 - Math.sqrt(5));
/** How far an experience's front reaches past its body. */
export const FRONT = 0.66;
const MAX_SPINES = 64;
const clamp01 = (x: number) => Math.max(0, Math.min(1, x || 0));
const MARK_ORDER: Record<Mark, number> = { barbed: 0, barred: 1, plain: 2 };

const markOf = (relation: string): Mark =>
	relation === 'supports' ? 'barred' : relation === 'contradicts' ? 'barbed' : 'plain';

/** A seeded generator, so a memory has the same hand every time it is drawn. */
function seeded(text: string) {
	let h = 2166136261;
	for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
	let a = h >>> 0;
	return () => {
		a = (a + 0x6d2b79f5) | 0;
		let t = Math.imul(a ^ (a >>> 15), 1 | a);
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

/** The wall's radius at an angle, in units of the shell's (angle 0 is a drop's front). */
export const wallAt = (round: boolean, angle: number) =>
	round ? 1 : 1 + FRONT * Math.max(0, Math.cos(angle)) ** 4;

/** The rings: one for each doubling of the times it has come to mind, at most nine. */
export const ringsOf = (n: number) => (n > 0 ? Math.min(9, Math.ceil(Math.log2(1 + n))) : 0);

/** The shape of a memory, from its measures and its links. */
export function shapeOf(m: SpecimenMemory, links: SpecimenLink[]): Shape {
	const round = m.lesson;
	const rnd = seeded(m.id);
	const strength = clamp01(m.strength);
	const kept = links
		.filter((l) => l.relation !== 'distilled_into')
		.map((l) => ({ id: l.id, mark: markOf(l.relation), weight: clamp01(l.weight) }))
		.sort((a, b) => b.weight - a.weight || a.id.localeCompare(b.id))
		.slice(0, MAX_SPINES)
		.sort(
			(a, b) =>
				MARK_ORDER[a.mark] - MARK_ORDER[b.mark] || b.weight - a.weight || a.id.localeCompare(b.id)
		);
	// Evenly round the shell, nearest the axis first, clear of the front where a stalk leaves.
	const step = kept.length ? TAU / kept.length : 0;
	const slots = kept
		.map((_, j) => (j - (kept.length - 1) / 2) * step + Math.PI)
		.sort((p, q) => Math.abs(p - Math.PI) - Math.abs(q - Math.PI) || q - p);
	const spines = kept.map((s, k) => ({ ...s, length: 0.32 + 0.95 * s.weight, angle: slots[k] }));
	const stalks = links
		.filter((l) => l.relation === 'distilled_into')
		.map((l, k, all) => ({
			id: l.id,
			// an experience points its front at its lesson; a lesson holds its experiences behind it
			angle: (l.direction === 'out' ? 0 : Math.PI) + (k - (all.length - 1) / 2) * 0.5,
			partner: l.partner ?? null
		}));
	// Granules: as many as it is strong, gathered on the side away from the light (top left).
	const granules = Math.round(280 * strength);
	const dots: [number, number, number][] = [];
	for (let k = 0; dots.length < granules && k < granules * 6; k++) {
		const a = k * GOLD + (rnd() - 0.5) * 0.5;
		const r = 0.4 + 0.46 * Math.sqrt((k + 0.5) / (granules * 6));
		const shade = 0.5 - 0.5 * (Math.cos(a) * -0.62 + Math.sin(a) * -0.78);
		if (rnd() > 0.2 + 0.8 * shade) continue;
		const w = wallAt(round, a);
		dots.push([Math.cos(a) * r * w, Math.sin(a) * r * w, 0.7 + 0.6 * rnd()]);
	}
	while (dots.length < granules) {
		const a = dots.length * GOLD;
		dots.push([Math.cos(a) * 0.6, Math.sin(a) * 0.6, 1]);
	}
	const threads = Array.from({ length: 56 }, () => ({
		len: 0.84 + 0.32 * rnd(),
		bend: (rnd() - 0.5) * 0.22
	}));
	const dormant = m.state === 'dormant';
	return {
		round,
		dashed: dormant,
		shell: strength,
		rings: ringsOf(m.access_count),
		granules,
		nucleolus: 0.028 + 0.062 * clamp01(m.stability),
		corona: dormant ? 0 : 1.45 * clamp01(m.accessibility),
		spines,
		stalks,
		dots,
		threads
	};
}

/** How far a specimen reaches from its centre, in units of its shell's radius. */
export function reachOf(s: Shape) {
	const spine = Math.max(0, ...s.spines.map((x) => x.length));
	return (s.round ? 1 : 1 + FRONT) + Math.max(spine, s.corona * 1.16);
}

export type Ink = { ink: [number, number, number]; paper: string };
const rgba = (c: [number, number, number], a: number) =>
	`rgba(${c[0]},${c[1]},${c[2]},${Math.max(0, Math.min(1, a)).toFixed(3)})`;

function wallPath(ctx: CanvasRenderingContext2D, round: boolean, scale = 1) {
	ctx.beginPath();
	if (round) return ctx.arc(0, 0, scale, 0, TAU);
	for (let k = 0; k <= 120; k++) {
		const a = (k / 120) * TAU;
		const r = wallAt(false, a) * scale;
		if (k) ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
		else ctx.moveTo(r, 0);
	}
	ctx.closePath();
}

/** A barbed spine's thorns: three pairs along the shaft, leaning outward. */
function barbs(ctx: CanvasRenderingContext2D, angle: number, bx: number, by: number, L: number) {
	for (const f of [0.4, 0.58, 0.76])
		for (const sg of [-1, 1]) {
			const b = angle + sg * 0.78;
			const qx = bx + Math.cos(angle) * L * f;
			const qy = by + Math.sin(angle) * L * f;
			ctx.moveTo(qx, qy);
			ctx.lineTo(qx + Math.cos(b) * L * 0.21, qy + Math.sin(b) * L * 0.21);
		}
}

/** One growth ring at radius r (in the shell's units), following the wall's shape. */
function ring(ctx: CanvasRenderingContext2D, round: boolean, r: number) {
	for (let q = 0; q <= 90; q++) {
		const a = (q / 90) * TAU;
		const rr = r * wallAt(round, a);
		if (q) ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
		else ctx.moveTo(Math.cos(a) * rr, Math.sin(a) * rr);
	}
}

/** One specimen at (x, y), its shell R pixels across the body, turned by rot. */
export function drawShape(
	ctx: CanvasRenderingContext2D,
	s: Shape,
	o: { x: number; y: number; R: number; rot: number } & Ink
) {
	const { x, y, R, rot, ink, paper } = o;
	if (R < 1) return;
	const px = (v: number) => v / R;
	ctx.save();
	ctx.translate(x, y);
	ctx.rotate(rot);
	// the corona: fine threads behind everything
	if (s.corona > 0) {
		const M = Math.max(10, Math.min(56, Math.round(R * 0.95)));
		ctx.beginPath();
		for (let k = 0; k < M; k++) {
			const t = s.threads[k % s.threads.length];
			const a = ((k + 0.5) * TAU) / M;
			const w = wallAt(s.round, a) * R * 0.99;
			const L = s.corona * R * t.len;
			const x0 = Math.cos(a) * w;
			const y0 = Math.sin(a) * w;
			const bend = t.bend * L;
			ctx.moveTo(x0, y0);
			ctx.quadraticCurveTo(
				x0 + Math.cos(a) * L * 0.5 - Math.sin(a) * bend,
				y0 + Math.sin(a) * L * 0.5 + Math.cos(a) * bend,
				x0 + Math.cos(a) * L,
				y0 + Math.sin(a) * L
			);
		}
		ctx.lineWidth = Math.max(0.4, Math.min(0.65, R * 0.0032));
		ctx.strokeStyle = rgba(ink, 0.27);
		ctx.stroke();
	}
	// the spines
	ctx.fillStyle = rgba(ink, 0.92);
	ctx.strokeStyle = rgba(ink, 0.92);
	ctx.lineWidth = Math.max(0.55, R * 0.0085);
	const half = Math.max(0.32, Math.min(1.5, R * 0.0072));
	for (const sp of s.spines) {
		const ca = Math.cos(sp.angle);
		const sa = Math.sin(sp.angle);
		const r0 = wallAt(s.round, sp.angle) * R * 0.97;
		const L = sp.length * R;
		const bx = ca * r0;
		const by = sa * r0;
		ctx.beginPath();
		ctx.moveTo(bx - sa * half, by + ca * half);
		ctx.lineTo(bx + ca * L, by + sa * L);
		ctx.lineTo(bx + sa * half, by - ca * half);
		ctx.closePath();
		ctx.fill();
		if (L <= 4) continue;
		ctx.beginPath();
		if (sp.mark === 'barred') {
			const h = Math.max(1.6, R * 0.17);
			const qx = bx + ca * L * 0.74;
			const qy = by + sa * L * 0.74;
			ctx.moveTo(qx - sa * h, qy + ca * h);
			ctx.lineTo(qx + sa * h, qy - ca * h);
		} else if (sp.mark === 'barbed') barbs(ctx, sp.angle, bx, by, L);
		ctx.stroke();
	}
	ctx.scale(R, R);
	const wall = Math.max(0.7, Math.min(1.5, R * 0.013));
	wallPath(ctx, s.round);
	ctx.fillStyle = paper;
	ctx.fill();
	if (s.dashed) {
		ctx.setLineDash([px(2.6), px(2.6)]);
		ctx.lineWidth = px(wall);
		ctx.strokeStyle = rgba(ink, 0.7);
		ctx.stroke();
		ctx.restore();
		return;
	}
	ctx.lineWidth = px(wall);
	ctx.strokeStyle = rgba(ink, 0.96);
	ctx.stroke();
	if (R >= 26) {
		wallPath(ctx, s.round, 0.955);
		ctx.lineWidth = px(wall * 0.55);
		ctx.strokeStyle = rgba(ink, 0.55);
		ctx.stroke();
	}
	// the rings, from just inside the wall toward the capsule
	if (s.rings) {
		ctx.beginPath();
		for (let k = 0; k < s.rings; k++)
			ring(ctx, s.round, 0.84 - (s.rings === 1 ? 0 : (k / (s.rings - 1)) * 0.36));
		ctx.lineWidth = px(Math.max(0.6, R * 0.006));
		ctx.strokeStyle = rgba(ink, 0.62);
		ctx.stroke();
	}
	// the granules: the light is the page's, whichever way the specimen turns
	ctx.save();
	if (s.round) ctx.rotate(-rot);
	ctx.beginPath();
	const g = Math.max(0.5, R * 0.0105);
	for (const [dx, dy, k] of s.dots) {
		ctx.moveTo(dx + px(g * k), dy);
		ctx.arc(dx, dy, px(g * k), 0, TAU);
	}
	ctx.fillStyle = rgba(ink, 0.78);
	ctx.fill();
	ctx.restore();
	// the capsule and, in it, the nucleolus
	if (R >= 12) {
		ctx.beginPath();
		ctx.arc(0, 0, 0.345, 0, TAU);
		ctx.fillStyle = paper;
		ctx.fill();
		ctx.lineWidth = px(Math.max(0.6, wall * 0.8));
		ctx.strokeStyle = rgba(ink, 0.9);
		ctx.stroke();
	}
	ctx.beginPath();
	ctx.arc(0.02, -0.015, Math.max(s.nucleolus, px(0.9)), 0, TAU);
	ctx.fillStyle = rgba(ink, 1);
	ctx.fill();
	ctx.restore();
}

/** The plate: the memory, and the lessons or experiences its stalks join it to, fitted to w x h. */
export function drawPlate(
	ctx: CanvasRenderingContext2D,
	s: Shape,
	w: number,
	h: number,
	inks: Ink
) {
	const reach = reachOf(s);
	const partners = s.stalks.map((st) => ({
		st,
		shape: st.partner ? shapeOf(st.partner, []) : null
	}));
	const pr = Math.max(0, ...partners.map((p) => (p.shape ? p.shape.shell * reachOf(p.shape) : 0)));
	// the scale: the memory and its partners side by side, its strength as the radius
	const span = 2 * s.shell * reach + (partners.length ? 1.2 + 2 * pr : 0);
	const K = Math.min(
		230,
		(w - 24) / Math.max(span, 0.4),
		(h - 24) / Math.max(2 * s.shell * reach, 0.4)
	);
	const lead = s.stalks[0];
	const rot = lead ? -lead.angle + (lead.angle === 0 ? 0 : Math.PI) : 0;
	const cx = partners.length
		? lead && lead.angle === 0
			? 12 + s.shell * reach * K
			: w - 12 - s.shell * reach * K
		: w / 2;
	const cy = h / 2;
	const R = s.shell * K;
	for (const p of partners) {
		if (!p.shape) continue;
		const a = p.st.angle + rot;
		const from = {
			x: cx + Math.cos(a) * wallAt(s.round, p.st.angle) * R,
			y: cy + Math.sin(a) * wallAt(s.round, p.st.angle) * R
		};
		const pR = p.shape.shell * K;
		const d = wallAt(s.round, p.st.angle) * R + 0.6 * K + pR * reachOf(p.shape);
		const px = cx + Math.cos(a) * d;
		const py = cy + Math.sin(a) * d;
		const to = { x: px - Math.cos(a) * pR, y: py - Math.sin(a) * pR };
		ctx.beginPath();
		ctx.moveTo(from.x, from.y);
		ctx.lineTo(to.x, to.y);
		ctx.lineWidth = Math.max(0.9, K * 0.012);
		ctx.strokeStyle = rgba(inks.ink, 0.92);
		ctx.stroke();
		for (const q of [from, to]) {
			ctx.beginPath();
			ctx.arc(q.x, q.y, Math.max(1.6, K * 0.014), 0, TAU);
			ctx.fillStyle = rgba(inks.ink, 0.95);
			ctx.fill();
		}
		drawShape(ctx, p.shape, { x: px, y: py, R: pR, rot: a + Math.PI, ...inks });
	}
	drawShape(ctx, s, { x: cx, y: cy, R, rot, ...inks });
}
