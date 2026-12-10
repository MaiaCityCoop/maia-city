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
export type Account = { id: string; name: string; email: string; emailVerified: boolean };
/** A part that loaded, or why not; stepUp: a passkey confirmation would let it load. */
export type Part<T> = { ok: true; data: T } | { ok: false; stepUp: boolean; error: string };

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

export type ProfileCalls = {
	getSession: () => Promise<Result<{ user: Account } | null>>;
	listUserPasskeys: () => Promise<Result<Key[]>>;
	listSessions: () => Promise<Result<unknown[]>>;
};

export const loadSessions = (c: Pick<ProfileCalls, 'listSessions'>) =>
	settle(c.listSessions, STEP_UP_TEXT.sessions, (all) => all?.length ?? 0);

export const loadKeys = (c: Pick<ProfileCalls, 'listUserPasskeys'>) =>
	settle(c.listUserPasskeys, '', (list) => list ?? []);

/**
 * The page's parts, each on its own: who you are (no account means signed out), your passkeys and
 * how many sessions you have. A refused part never hides another.
 */
export async function loadProfile(c: ProfileCalls) {
	// settle never throws, so one part's refusal cannot reject the others.
	const [session, keys, sessions] = await Promise.all([
		settle(c.getSession, '', (s) => s?.user ?? null),
		loadKeys(c),
		loadSessions(c)
	]);
	return {
		account: session.ok ? session.data : null,
		accountError: session.ok ? null : session.error,
		keys,
		sessions
	};
}
