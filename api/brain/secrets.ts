// I-99: what looks like a credential never enters the shared brain, which every agent reads.
// KEYS are the shapes of well-known keys (I-426 added Polar, Standard Webhooks, Neon API keys and a
// Postmark token, a UUID that only its name gives away). NAMED are the looser shapes: a password in
// a URL and a named assignment of a long value with a digit in it.
export const KEYS = [
	/-----BEGIN [A-Z ]*PRIVATE KEY-----/,
	/\bAKIA[0-9A-Z]{16}\b/,
	/\bgh[pousr]_[A-Za-z0-9]{30,}|\bgithub_pat_[A-Za-z0-9_]{40,}/,
	/\bsk-[A-Za-z0-9_-]{20,}|\bnpg_[A-Za-z0-9]{10,}|\bAIza[\w-]{35}/,
	/\bxox[abprs]-[A-Za-z0-9-]{10,}/,
	/\beyJ[\w-]{8,}\.[\w-]{8,}\.[\w-]{8,}/,
	/\bpolar_[a-z]{2,4}_[A-Za-z0-9_]{20,}/,
	/\bwhsec_[A-Za-z0-9+/=]{24,}/,
	/\bnapi_[A-Za-z0-9]{40,}/,
	/postmark[\w-]*["'`\]]*\s*[:=,]\s*["'`]?[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i
];
const NAMED = [
	/\b[a-z][a-z0-9+.-]*:\/\/[^\s/:@]+:[^\s/@]{3,}@/i,
	/(password|passwd|secret|api[_-]?key|token)["']?\s*[:=]\s*["']?(?=[^\s"']*\d)[^\s"']{12,}/i
];
const SECRETS = [...KEYS, ...NAMED];

/** True when any string anywhere in the value looks like a secret. */
export function holdsSecret(value: unknown): boolean {
	if (typeof value === 'string') return SECRETS.some((s) => s.test(value));
	if (value && typeof value === 'object') return Object.values(value).some(holdsSecret);
	return false;
}

/** True when the text holds the shape of a well-known key (not only a named long value). */
export const holdsKey = (text: string): boolean => KEYS.some((s) => s.test(text));
