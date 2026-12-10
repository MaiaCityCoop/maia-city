// I-281: the one table from a file's extension to its MIME type. scripts/session-files.ts names
// what it commits with it and artifact.from_branch stores the bytes it reads under it.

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

/** The extension a MIME type is written with, for bytes that came without a name. */
export function extensionOf(mediaType: string): string {
	return Object.entries(TYPES).find(([, t]) => t === mediaType)?.[0] ?? 'bin';
}

/** The artifact kind a file of this type is kept as. */
export const kindOf = (mediaType: string) =>
	mediaType.startsWith('image/') ? 'image' : mediaType.startsWith('video/') ? 'video' : 'file';
