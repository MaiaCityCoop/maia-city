// I-62: overlapping work is caught when it is defined. A goal lists the files the intent will
// touch under "## Touches" (one path per bullet, a folder ends with /); two lists overlap where a
// path is equal or one is a folder holding the other. Pure, so the rule is tested alone.

const TOUCHES = /^##[ \t]+touches[ \t]*$((?:\n(?!#).*)*)/im;

/** The paths a goal says it will touch, in order, without duplicates. */
export function touchesOf(goal: string): string[] {
	const block = TOUCHES.exec(goal)?.[1] ?? '';
	const paths = block
		.split('\n')
		.map((l) => /^\s*[-*]\s+`?([^`\s]+)`?/.exec(l)?.[1])
		.filter((p): p is string => !!p);
	return [...new Set(paths)];
}

const covers = (a: string, b: string) => a === b || (a.endsWith('/') && b.startsWith(a));

/** The paths of `mine` that collide with `theirs`. */
export const overlapping = (mine: string[], theirs: string[]) =>
	mine.filter((m) => theirs.some((t) => covers(m, t) || covers(t, m)));

/** True when the goal names the intent (I-n), saying how it builds on it. */
export const names = (goal: string, intent: string) => new RegExp(`\\b${intent}\\b`).test(goal);
