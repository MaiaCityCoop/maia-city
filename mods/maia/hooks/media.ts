// I-54: images and artifacts from a Claude session land on the intent it holds, as artifacts.
// The mod reads the bytes from the engine (a pasted image, a tool's screenshot, a file sent to
// the user) and uploads them itself through the session's maia MCP: blob.put, then artifact.add
// by the hash live computed. The model never carries the bytes. No claude-code imports: the
// gate (gates/session-media.test.ts) runs this under bun test.

export type MediaCall = { op: string; input?: Record<string, unknown> };
/** Runs ops through the session's maia MCP; returns each op's result or throws. */
export type MediaExec = (calls: MediaCall[]) => Promise<unknown[]>;
export type MediaClaim = { intent: string; name: string };
/**
 * One item to attach: its bytes as base64, what they are, and the artifact's title. `size`, the
 * decoded size, stands in for the bytes of an item too large to read.
 */
export type MediaItem = { base64: string; mediaType: string; title: string; size?: number };
export type MediaImage = { base64: string; mediaType: string };

/** live's blob.put limit. */
export const MAX_MEDIA = 5 * 1024 * 1024;

/** Decoded size of a base64 string. */
const sizeOf = (b64: string) =>
	Math.floor((b64.length * 3) / 4) - (b64.endsWith('==') ? 2 : b64.endsWith('=') ? 1 : 0);

/** A cheap identity for bytes within one session: length plus a sample of the string. */
const keyOf = (b64: string) =>
	`${b64.length}:${b64.slice(0, 48)}:${b64.slice(b64.length >> 1, (b64.length >> 1) + 48)}:${b64.slice(-48)}`;

/**
 * Stores each item as a blob and links it to the held intent. Nothing without a claim or with
 * the switch off; items over 5 MB are skipped and named; bytes already in `seen` go up once.
 */
export async function attachMedia(
	exec: MediaExec,
	held: MediaClaim | null,
	on: boolean,
	items: MediaItem[],
	seen: Set<string> = new Set()
): Promise<{ attached: number; skipped: string[] }> {
	const out = { attached: 0, skipped: [] as string[] };
	if (!held || !on) return out;
	for (const item of items) {
		if ((item.size ?? sizeOf(item.base64)) > MAX_MEDIA) {
			out.skipped.push(item.title);
			continue;
		}
		const key = keyOf(item.base64);
		if (seen.has(key)) continue;
		seen.add(key);
		const [put] = (await exec([
			{ op: 'blob.put', input: { base64: item.base64, contentType: item.mediaType } }
		])) as [{ hash: string }];
		await exec([
			{
				op: 'artifact.add',
				input: {
					intent: held.intent,
					kind: item.mediaType.startsWith('image/') ? 'image' : 'file',
					title: item.title.slice(0, 200),
					blob_hash: put.hash
				}
			}
		]);
		out.attached++;
	}
	return out;
}

const str = (v: unknown) => (typeof v === 'string' && v.length > 0 ? v : undefined);

/** The image a block carries, in any of the shapes tools answer with; else undefined. */
function imageOf(o: Record<string, unknown>): MediaImage | undefined {
	if (o.type !== 'image') return undefined;
	const src = (o.source ?? {}) as Record<string, unknown>;
	const file = (o.file ?? {}) as Record<string, unknown>;
	// MCP: { data, mimeType }; API: { source: { data, media_type } }; Read: { file: { base64, type } }.
	const base64 = str(o.data) ?? str(src.data) ?? str(file.base64);
	const mediaType =
		str(o.mimeType) ?? str(src.media_type) ?? str(file.type) ?? str(o.mediaType) ?? 'image/png';
	return base64 ? { base64, mediaType } : undefined;
}

/** Every image block in a tool's result, however deep. */
export function findImages(value: unknown, depth = 0, out: MediaImage[] = []): MediaImage[] {
	if (depth > 8 || value == null || typeof value !== 'object') return out;
	const img = imageOf(value as Record<string, unknown>);
	if (img) {
		out.push(img);
		return out;
	}
	for (const v of Object.values(value as Record<string, unknown>)) findImages(v, depth + 1, out);
	return out;
}

/** The artifact tools whose results name a published artifact. */
const PUBLISH = /^mcp__claude-artifacts__(publish_version|publish_files|edit_version)$/;

/** The claude.ai links a publish tool answered with; none for any other tool. */
export function artifactLinks(tool: string, ran: unknown): string[] {
	if (!PUBLISH.test(tool)) return [];
	const urls = JSON.stringify(ran ?? '').match(/https:\/\/claude\.ai\/[\w\-./?=&%#]+/g) ?? [];
	return [...new Set(urls)];
}

const TYPES: Record<string, string> = {
	png: 'image/png',
	jpg: 'image/jpeg',
	jpeg: 'image/jpeg',
	gif: 'image/gif',
	webp: 'image/webp',
	svg: 'image/svg+xml',
	pdf: 'application/pdf',
	html: 'text/html',
	md: 'text/markdown',
	txt: 'text/plain',
	csv: 'text/csv',
	json: 'application/json',
	mp4: 'video/mp4',
	mov: 'video/quicktime',
	webm: 'video/webm'
};

/** The MIME type a file's extension names. */
export function mediaTypeOf(path: string): string {
	const ext = /\.([a-z0-9]+)$/i.exec(path)?.[1]?.toLowerCase() ?? '';
	return TYPES[ext] ?? 'application/octet-stream';
}
