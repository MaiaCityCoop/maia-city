// I-408: a file's git object id (sha1 of "blob <length>\0" and its bytes), as a commit's tree names
// it, so the judge can tell which gate version a commit carries from the bytes it already stores.
import { sha1 } from '@noble/hashes/legacy.js';
import { bytesToHex } from '@noble/hashes/utils.js';

export function gitBlobId(bytes: Uint8Array): string {
	const head = new TextEncoder().encode(`blob ${bytes.length}\0`);
	const all = new Uint8Array(head.length + bytes.length);
	all.set(head);
	all.set(bytes, head.length);
	return bytesToHex(sha1(all));
}
