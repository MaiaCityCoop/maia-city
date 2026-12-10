// I-284: an image artifact shows its picture. Each stored image (jpeg, png, webp) gets a thumbnail
// when it is added: a JPEG of at most 256 px, smaller than the original, turned upright by EXIF.
// Images stored before get theirs from the backfill pass; one that cannot be read keeps the file
// tile and is not tried again. In the browser, a link that expired is asked for once more, fresh.
import { afterAll, beforeAll, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import jpeg from 'jpeg-js';
import { PNG } from 'pngjs';
import type { User } from '../api/identity';
import { nextSrc } from '../src/lib/blob-src';

let run: (name: string, input?: object) => Promise<any>;
let sql: (q: string, p?: unknown[]) => Promise<any[]>;
let backfill: () => Promise<{ made: number; none: number; left: number }>;
let stop = async () => {};
const admin: User = { id: 'u-img', name: 'Ada', role: 'admin', liveRole: 'admin', agent: true };

beforeAll(async () => {
	const { startLocal } = await import('../api/local');
	const local = await startLocal({
		dataDir: 'memory://',
		apiUrl: 'http://localhost:0',
		filesDir: `/tmp/maia-thumbs-${process.pid}`
	});
	stop = local.stop;
	sql = (q, p = []) => local.adapters.db.query(q, p);
	const ops = await import('../api/ops');
	const { backfillThumbnails } = await import('../api/thumbs/store');
	run = (name, input = {}) => ops.runOp(name, input, admin);
	backfill = () => backfillThumbnails(ops.contextFor(admin));
});
afterAll(() => stop());

/** A noisy picture, so its original is large, as a photo's is. */
function pixels(width: number, height: number) {
	const data = new Uint8Array(width * height * 4);
	let seed = 7;
	for (let i = 0; i < data.length; i++) {
		seed = (seed * 1103515245 + 12345) & 0x7fffffff;
		data[i] = i % 4 === 3 ? 255 : (seed >> 8) & 255;
	}
	return { width, height, data };
}
const jpegOf = (w: number, h: number) => new Uint8Array(jpeg.encode(pixels(w, h), 90).data);
const pngOf = (w: number, h: number) =>
	new Uint8Array(
		PNG.sync.write(
			Object.assign(new PNG({ width: w, height: h }), { data: Buffer.from(pixels(w, h).data) })
		)
	);
/** 480 x 320, lossy: smaller than a thumbnail would be. */
const WEBP = Uint8Array.from(
	Buffer.from(
		'UklGRs4DAABXRUJQVlA4IMIDAABQOwCdASrgAUABPpFIoU0lpCMiIAgAsBIJZ27hd9MAvP/r+H/sS6wFH/+n9q/jclBJgHBv6f5/oAFOt/PwxyjT0lFmG3XwQpJZyKay7Lfz5H3tH6I6ybbAVZNtgKsm2wCToppeJNZdlv5+GOUaekosw26+CFJKlPr4IUks5FNZdlv5+GOUaekosw26+BUvBSUWYbdfBCklnIprLst/PwxyjT0dA6Lcp7IFSNaE/4hXwXH2M0Z3UpFZuCJDT0lFmG3XwQpJZyKay7Lfz8Mco09G+jIrKQqzdHmbo8zdHmbo8zdHmaf+hAL0IBehAL0IBehAL0IBehAIdLIWW/n4Y5Rp6SizDbr4IUks5FNZbpyzkU1l2W/n4Y5Rp6SizDbr4IUks5C8fNeoqfvPUVP3nqKn7z1FTO1PghSSzkU1l2W/n4Y5Rp6SizDbr4FS8FJRZht18EKSWcimsuy38/DHKNPRwgUlFmG3XwQpJZyKay7Lfz8Mco09JPTRijT0lFmG3XwQpJZyKay7Lfz8McoyfvPwxyjT0lFmG3XwQpJZyKay7Lfz8JjLst/PwxyjT0lFmG3XwQpJZyKay7LcRK1kuG9lrIVlQL866a1CYfpwIoLfhjlGnpKLMNuvghSSzkU1l2W/nmAA/v+hyiIv/9ae/zT3+Uy+Gj//jttD2IGPonvDu5zIXqKT6Ya3h3c5kL1FJ9MNbw72zTrEiNUNN/xQa+8KYqP5LM+Xv+KDX3hTFR/JZpqiF8cBTweJbYl2IDqpa8nFliyxZYssWWLLFliyxZZPn/46bAAAAAGTDmIXFSH1yTwSwmwIpMAA/BLCv6tRkIHgAAAAAAAArsU3UZR1BMU/gqBYKsq3YEemsbrb53+/BEhNInFNywKPIGpkWNjUozixsalGcWNjUozixsalGcWNjUozixsalGcWmNC/6pJUDHhFklG5FNfOrxp+Izrxp+Izrxp+Izrxp+Izrxp+I2jRnv5JuSzgAAAAAfvjOdiAAAAUkLp0oxHR7yR2J5SgE8pQCeUoBPKUAnlKATylAJ5SgE8pQCeUoBPKUAnlKATylAJ5S1MQhA4rnAAAAAAAMS7Ygxfbzkm0t50fVRikun+S+W86PqoxSXT/JfL0f8g1WUNUAAAAyLU7kW6ghj23485aEMe2/HnLQhj23485aEMfQ1ajH4AAAAAAh9a20m4AABdJjHPZJUaxD+Mo1kbdJJmAPz/yZCXTRVEWcsD3J97ua9hjnbhv5sszWO7IRySTMAkqfQvqOSzTXAAAAAAAAAAAAA==',
		'base64'
	)
);

/** A JPEG with an EXIF orientation (6: the camera was turned; shown turned 90 degrees). */
function withOrientation(bytes: Uint8Array, o: number) {
	const tiff = [
		0x4d,
		0x4d,
		0,
		42,
		0,
		0,
		0,
		8,
		0,
		1,
		0x01,
		0x12,
		0,
		3,
		0,
		0,
		0,
		1,
		0,
		o,
		0,
		0,
		0,
		0,
		0,
		0,
		0,
		0
	];
	const body = [...Buffer.from('Exif\0\0'), ...tiff];
	const app1 = [0xff, 0xe1, (body.length + 2) >> 8, (body.length + 2) & 255, ...body];
	return new Uint8Array([...bytes.subarray(0, 2), ...app1, ...bytes.subarray(2)]);
}

/** A large WebP: the small one, its frame repeated in a padding chunk no decoder reads. */
const webpOf = () => {
	const pad = new Uint8Array(60_000);
	const riff = new Uint8Array([...WEBP, ...Buffer.from('JUNK'), 0x60, 0xea, 0, 0, ...pad]);
	new DataView(riff.buffer).setUint32(4, riff.length - 8, true);
	return riff;
};
const read = (hash: string) => readFileSync(`/tmp/maia-thumbs-${process.pid}/blobs/${hash}`);

const put = async (bytes: Uint8Array, contentType: string) =>
	(await run('blob.put', { base64: Buffer.from(bytes).toString('base64'), contentType }))
		.hash as string;

async function addImage(bytes: Uint8Array, type: string, title: string) {
	const blob_hash = await put(bytes, type);
	const { id } = await run('artifact.add', { kind: 'image', title, blob_hash });
	return (await run('artifact.library')).find((r: any) => r.id === id);
}

const thumbOf = async (hash: string) => {
	const [b] = await sql('SELECT size::int AS size, content_type FROM blob WHERE hash = $1', [hash]);
	return b as { size: number; content_type: string };
};

test('a stored jpeg, png and webp each get a JPEG thumbnail of at most 256 px, smaller than the original', async () => {
	for (const [bytes, type, w, h] of [
		[jpegOf(1600, 1200), 'image/jpeg', 256, 192],
		[pngOf(900, 600), 'image/png', 256, 171],
		[webpOf(), 'image/webp', 256, 171]
	] as const) {
		const row = await addImage(bytes, type, `Picture ${type}`);
		expect(row.thumbnail_hash, type).toMatch(/^[0-9a-f]{64}$/);
		expect(row.thumbnail_url, type).toBeTruthy();
		const thumb = await thumbOf(row.thumbnail_hash);
		expect(thumb.content_type).toBe('image/jpeg');
		expect(thumb.size).toBeLessThan(bytes.length);
		expect(thumb.size).toBeLessThan(40_000);
		const decoded = jpeg.decode(read(row.thumbnail_hash));
		expect([decoded.width, decoded.height], type).toEqual([w, h]);
	}
});

test('an image already smaller than a thumbnail is its own', async () => {
	const row = await addImage(WEBP, 'image/webp', 'Small');
	expect(row.thumbnail_hash).toBe(row.blob_hash);
});

test('a phone photo stored turned (EXIF orientation 6) gets an upright thumbnail', async () => {
	const row = await addImage(withOrientation(jpegOf(1600, 1200), 6), 'image/jpeg', 'Turned');
	const decoded = jpeg.decode(read(row.thumbnail_hash));
	expect([decoded.width, decoded.height]).toEqual([192, 256]);
});

test('images stored before get theirs from the backfill; an unreadable one is tried once', async () => {
	const old = await addImage(jpegOf(800, 600), 'image/jpeg', 'Stored before I-284');
	await sql('UPDATE artifact SET thumbnail_hash = NULL WHERE id = $1', [old.id]);
	const broken = await addImage(new TextEncoder().encode('not a picture'), 'image/png', 'Broken');
	expect(broken.thumbnail_hash).toBeNull();
	const notes = await put(new TextEncoder().encode('# notes'), 'text/markdown');
	const { id: doc } = await run('artifact.add', {
		kind: 'doc',
		title: 'notes.md',
		blob_hash: notes
	});

	const first = await backfill();
	expect(first.made).toBe(1);
	expect(first.none).toBe(1);
	const rows = await run('artifact.library');
	expect(rows.find((r: any) => r.id === old.id).thumbnail_hash).toMatch(/^[0-9a-f]{64}$/);
	expect(rows.find((r: any) => r.id === broken.id).thumbnail_hash).toBeNull();
	expect(rows.find((r: any) => r.id === doc).thumbnail_hash).toBeNull();
	expect(await backfill()).toEqual({ made: 0, none: 0, left: 0 });
});

test('a picture whose link expired is asked for once more, fresh, then falls back', async () => {
	const asked: string[] = [];
	const fresh = async (h: string) => (asked.push(h), `https://files.example/${h}?fresh`);
	expect(await nextSrc('abc', 1, fresh)).toBe('https://files.example/abc?fresh');
	expect(await nextSrc('abc', 2, fresh)).toBeNull();
	expect(asked).toEqual(['abc']);
	const failing = async () => Promise.reject(new Error('not_found'));
	expect(await nextSrc('abc', 1, failing)).toBeNull();
});

test('the list, the viewer and the chat show stored images the one way (BlobImage)', () => {
	const src = (f: string) => readFileSync(`src/lib/${f}`, 'utf8');
	expect(src('ArtifactLibrary.svelte')).toMatch(/<BlobImage[\s\S]*?hash=\{r\.thumbnail_hash\}/);
	expect(src('ArtifactView.svelte')).toMatch(
		/isImage && r\.blob_hash\}\s*[\s\S]*?<BlobImage hash=\{r\.blob_hash\}/
	);
	expect(src('ChatImages.svelte')).toMatch(/<BlobImage hash=\{img\.hash\}/);
	for (const f of ['ArtifactLibrary.svelte', 'ArtifactView.svelte', 'ChatImages.svelte'])
		expect(src(f), f).not.toMatch(/<img /);
});
