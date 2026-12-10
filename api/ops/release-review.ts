// I-272: what a person reviews before signing, read from live's own records: per intent its First
// principles, the areas its merge touched and whether the change is quiet. The one place these
// rules live; the release ops only call them.

/** The areas a signer must look at, each with the paths that mean it. */
const AREAS: [string, RegExp][] = [
	['access', /^api\/(access\/|auth\.ts$|identity\.ts$)/],
	['secrets and services', /^(api\/(config\.ts$|services\/|adapters\/)|\.env)/],
	['billing', /^api\/(billing\/|ops\/billing)/],
	['database migrations', /^db\/migrations\//],
	['workflows and deploy', /^(\.github\/workflows\/|neon\.ts$)/],
	['maia mod and worker', /^(mods\/|cloud\/worker\.md$)/]
];

/** The risky areas these paths touch, in the order above. */
export function riskAreas(paths: string[]): string[] {
	return AREAS.filter(([, re]) => paths.some((p) => re.test(p))).map(([name]) => name);
}

const QUIET = /^(gates\/|test\/|e2e\/)|\.test\.ts$/;

/** A change to tests and gates only: little to review. No paths is not quiet, it is unknown. */
export function isQuiet(paths: string[]): boolean {
	return paths.length > 0 && paths.every((p) => QUIET.test(p));
}

/** The text of the goal's "## First principles" section, or null. */
export function principlesOf(goal: string): string | null {
	const m = /^## First principles[ \t]*\n([\s\S]*?)(?=^## |(?![\s\S]))/m.exec(goal);
	const text = m?.[1]?.trim();
	return text ? text : null;
}
