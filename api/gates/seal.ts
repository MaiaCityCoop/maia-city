// I-322: the judge's seal on a verdict. The judge is the only code that writes verdicts (G-4); the
// seal makes that checkable on the row itself: an HMAC over everything the judge decided, under a
// key only the judge holds. Reuse (same tree, same inputs) stands only on a row whose seal holds,
// so a row written or changed by anything else is never reused. Pure: the key is passed in.
import { hmac } from '@noble/hashes/hmac.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex } from '@noble/hashes/utils.js';

/** Bump when what a seal covers changes: older seals stop holding, and those gates are measured. */
export const SEAL_VERSION = 'verdict-seal-v1';

/** What a seal covers: every column that decides whether, and where, a verdict may be reused. */
export type Sealed = {
	id: string;
	gate_id: string;
	def_hash: string;
	commit_sha: string;
	ref: string | null;
	pr_number: number | null;
	value: number;
	pass: boolean;
	input_hash: string | null;
	judge: string;
};

const text = (s: string) => new TextEncoder().encode(s);

/** The seal key, derived from a secret with this purpose's own label. */
export const sealKey = (secret: string) => hmac(sha256, text(secret), text(SEAL_VERSION));

/** The row's seal under a key. Numbers as the database gives them back (double precision). */
export function sealOf(key: Uint8Array, v: Sealed) {
	const fields = [
		SEAL_VERSION,
		v.id,
		v.gate_id,
		v.def_hash,
		v.commit_sha,
		v.ref ?? '',
		v.pr_number == null ? '' : String(Number(v.pr_number)),
		String(Number(v.value)),
		v.pass ? '1' : '0',
		v.input_hash ?? '',
		v.judge
	];
	return bytesToHex(hmac(sha256, key, text(JSON.stringify(fields))));
}

/** Whether a row carries the seal it should: compared in constant time. */
export function sealHolds(key: Uint8Array, v: Sealed & { seal: string | null }) {
	if (!v.seal || v.seal.length !== 64) return false;
	const want = sealOf(key, v);
	let diff = 0;
	for (let i = 0; i < 64; i++) diff |= want.charCodeAt(i) ^ v.seal.charCodeAt(i);
	return diff === 0;
}
