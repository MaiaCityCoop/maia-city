// I-314: the profile page loads each part on its own. Better Auth guards some endpoints with a
// fresh session (younger than freshAge, a day): the session list (SESSION_NOT_FRESH) and deleting
// the account (SESSION_EXPIRED). Such a refusal is not a failure of the page: the part asks for a
// passkey confirmation (confirmWithPasskey in api.ts) and retries itself.

export type Result<T> = { data: T | null; error: { code?: string; message?: string } | null };
export type Key = {
	id: string;
	name?: string | null;
	createdAt: Date | string;
	deviceType?: string;
};
export type Account = {
	id: string;
	name: string;
	email: string;
	emailVerified: boolean;
	createdAt?: Date | string;
};
/** A part that loaded, or why not; stepUp: a passkey confirmation would let it load. */
export type Part<T> = { ok: true; data: T } | { ok: false; stepUp: boolean; error: string };

/** A placeholder address (a passkey-only account) is no email at all. */
export const realEmail = (a: Account) => (/@passkey\.invalid$/.test(a.email) ? null : a.email);

/** A change's answer, or its failure as an Error the page shows. */
export async function must<T>(call: Promise<Result<T>>): Promise<T> {
	const res = await call;
	if (res.error) throw new Error(res.error.message ?? 'That did not work. Try again.');
	return res.data as T;
}

/** What a part says when it needs a fresh session: what to do, never Better Auth's code. */
export const STEP_UP_TEXT = {
	sessions: 'Confirm with your passkey to see your sessions.',
	delete: 'Confirm with your passkey, then delete your account.'
} as const;

const FRESHNESS = /^SESSION_(NOT_FRESH|EXPIRED)$|not fresh|session.*expired/i;

/** True when Better Auth refused only because the session is not fresh enough. */
export function needsStepUp(error: unknown): boolean {
	if (!error || typeof error !== 'object') return false;
	const { code, message } = error as { code?: unknown; message?: unknown };
	return [code, message].some((s) => typeof s === 'string' && FRESHNESS.test(s));
}

/** One call, settled: its data, or a plain reason (the step-up text when freshness refused it). */
export async function settle<T, U = T>(
	call: () => Promise<Result<T>>,
	stepUpText: string,
	shape: (data: T | null) => U = (d) => d as U
): Promise<Part<U>> {
	try {
		const res = await call();
		if (!res.error) return { ok: true, data: shape(res.data) };
		if (needsStepUp(res.error)) return { ok: false, stepUp: true, error: stepUpText };
		return {
			ok: false,
			stepUp: false,
			error: res.error.message ?? 'That did not load. Try again.'
		};
	} catch (e) {
		return { ok: false, stepUp: false, error: e instanceof Error ? e.message : String(e) };
	}
}

// I-377: the session list as one row per signed-in device. A session is a browser sign-in (I-304
// binds it to the environment whose page made it); agents hold OAuth tokens, not sessions, but the
// browser window that approved one (the Claude app's) leaves a session, so it is named.

/** A session as Better Auth lists it, with our `audience` (api/auth.ts). */
export type RawSession = {
	id: string;
	token: string;
	userAgent?: string | null;
	audience?: string | null;
	createdAt?: Date | string;
	updatedAt?: Date | string;
};
export type Device = {
	id: string;
	token: string;
	browser: string;
	system: string;
	/** The environment the session is bound to, in the board's words. */
	env: string;
	signedIn: string;
	lastActive: string;
	current: boolean;
};

// First match wins: Edge and the Claude app say Chrome too, Chrome says Safari too.
const BROWSERS: [RegExp, string][] = [
	[/\bClaude\//, 'Claude app'],
	[/\bEdg(e|A|iOS)?\//, 'Edge'],
	[/\b(OPR|Opera)\//, 'Opera'],
	[/\b(Firefox|FxiOS)\//, 'Firefox'],
	[/\b(HeadlessChrome|Chrome|CriOS)\//, 'Chrome'],
	[/\bSafari\//, 'Safari']
];
const SYSTEMS: [RegExp, string][] = [
	[/\biPhone\b/, 'iPhone'],
	[/\biPad\b/, 'iPad'],
	[/\bAndroid\b/, 'Android'],
	[/\bWindows\b/, 'Windows'],
	[/\bMac OS X\b|\bMacintosh\b/, 'macOS'],
	[/\bCrOS\b/, 'ChromeOS'],
	[/\bLinux\b/, 'Linux']
];
const first = (ua: string, table: [RegExp, string][]) => table.find(([re]) => re.test(ua))?.[1];

/** "Safari on iPhone": what a user agent says, in two words. */
export function readAgent(ua: string | null | undefined) {
	return {
		browser: (ua && first(ua, BROWSERS)) || 'Unknown browser',
		system: (ua && first(ua, SYSTEMS)) || 'unknown system'
	};
}

const ENV: Record<string, string> = {
	'maia-city:live': 'live',
	'maia-city:staging': 'next',
	'maia-city:local': 'local hand-off'
};
/** An ISO moment, or '' for a date the account system did not give. */
export const iso = (d: Date | string | undefined) => {
	const t = d ? new Date(d) : null;
	return t && !Number.isNaN(t.getTime()) ? t.toISOString() : '';
};

/** One row per session: this device first, then the most recently active. */
export function deviceRows(all: RawSession[] | null | undefined, current: string | null): Device[] {
	return (all ?? [])
		.map((s) => ({
			id: s.id,
			token: s.token,
			...readAgent(s.userAgent),
			env: (s.audience && ENV[s.audience]) || 'unbound',
			signedIn: iso(s.createdAt),
			lastActive: iso(s.updatedAt),
			current: s.id === current
		}))
		.sort(
			(a, b) => Number(b.current) - Number(a.current) || b.lastActive.localeCompare(a.lastActive)
		);
}

export type ProfileCalls = {
	getSession: () => Promise<Result<{ user: Account; session?: { id: string } } | null>>;
	listUserPasskeys: () => Promise<Result<Key[]>>;
	listSessions: () => Promise<Result<RawSession[]>>;
};

export const loadSessions = (c: Pick<ProfileCalls, 'listSessions'>, current: string | null) =>
	settle(c.listSessions, STEP_UP_TEXT.sessions, (all) => deviceRows(all, current));

export const loadKeys = (c: Pick<ProfileCalls, 'listUserPasskeys'>) =>
	settle(c.listUserPasskeys, '', (list) => list ?? []);

/**
 * The page's parts, each on its own: who you are (no account means signed out), your passkeys and
 * the devices you are signed in on. A refused part never hides another.
 */
export async function loadProfile(c: ProfileCalls) {
	// settle never throws, so one part's refusal cannot reject the others. The session list loads
	// beside who you are; this device is marked once both are in.
	const [session, keys, raw] = await Promise.all([
		settle(c.getSession, '', (s) => s ?? null),
		loadKeys(c),
		settle(c.listSessions, STEP_UP_TEXT.sessions, (all) => all ?? [])
	]);
	const currentSession = (session.ok && session.data?.session?.id) || null;
	const sessions: Part<Device[]> = raw.ok
		? { ok: true, data: deviceRows(raw.data, currentSession) }
		: raw;
	return {
		account: session.ok ? (session.data?.user ?? null) : null,
		accountError: session.ok ? null : session.error,
		currentSession,
		keys,
		sessions
	};
}
