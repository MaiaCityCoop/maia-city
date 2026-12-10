// I-284: an image artifact's thumbnail, made once on the server from the stored image: about
// 256 px on its longest side, as a JPEG of a few KB, so the Artifacts list never loads an original.
// Pure JavaScript decoders (jpeg-js, pngjs, omggif) and WebP's wasm decoder, bundled into the
// function (no native binaries on Neon Functions). Anything it cannot read gives null: the list
// then shows the file tile.
import { readFile } from 'node:fs/promises';
import jpeg from 'jpeg-js';
import { PNG } from 'pngjs';
import { GifReader } from 'omggif';
import decodeWebp, { init as initWebp } from '@jsquash/webp/decode.js';
// @ts-expect-error TypeScript reads no types for a package's .wasm file. It is the bytes in the
// deployed bundle (esbuild's binary loader, scripts/build-fn.mjs) and the file's path under Bun.
import wasmImport from '@jsquash/webp/codec/dec/webp_dec.wasm';
const webpWasm = wasmImport as Uint8Array | string;

/** The longest side of a thumbnail, in pixels. */
export const THUMB_SIZE = 256;
/** Images larger than this many pixels are not decoded (a few bytes can claim a huge canvas). */
const MAX_PIXELS = 50_000_000;
const QUALITY = 78;

type Rgba = { width: number; height: number; data: Uint8Array | Uint8ClampedArray };

let webpReady: Promise<void> | null = null;
const readyWebp = () =>
	(webpReady ??= (async () => {
		const bytes = typeof webpWasm === 'string' ? await readFile(webpWasm) : webpWasm;
		await initWebp(await WebAssembly.compile(bytes as Uint8Array<ArrayBuffer>));
	})());

const u32be = (b: Uint8Array, i: number) =>
	((b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]) >>> 0;
const u24le = (b: Uint8Array, i: number) => b[i] | (b[i + 1] << 8) | (b[i + 2] << 16);

/** The canvas a WebP or PNG header claims, read before decoding; null when it cannot be read. */
function claimedSize(b: Uint8Array, type: string): { width: number; height: number } | null {
	if (type === 'image/png' && b.length >= 24) return { width: u32be(b, 16), height: u32be(b, 20) };
	if (type === 'image/webp' && b.length >= 30) {
		const chunk = String.fromCharCode(b[12], b[13], b[14], b[15]);
		if (chunk === 'VP8X') return { width: u24le(b, 24) + 1, height: u24le(b, 27) + 1 };
		if (chunk === 'VP8 ')
			return { width: (b[26] | (b[27] << 8)) & 0x3fff, height: (b[28] | (b[29] << 8)) & 0x3fff };
		if (chunk === 'VP8L') {
			const v = b[21] | (b[22] << 8) | (b[23] << 16) | (b[24] << 24);
			return { width: (v & 0x3fff) + 1, height: ((v >>> 14) & 0x3fff) + 1 };
		}
	}
	return null;
}

/** EXIF orientation (1-8) of a JPEG, 1 when it has none: phones store photos turned. */
export function orientationOf(b: Uint8Array): number {
	let i = 2;
	while (i + 4 < b.length && b[i] === 0xff) {
		const marker = b[i + 1];
		const len = (b[i + 2] << 8) | b[i + 3];
		if (marker === 0xe1 && String.fromCharCode(...b.subarray(i + 4, i + 8)) === 'Exif') {
			const t = i + 10;
			const le = b[t] === 0x49;
			const u16 = (k: number) => (le ? b[k] | (b[k + 1] << 8) : (b[k] << 8) | b[k + 1]);
			const u32 = (k: number) => (le ? (u16(k) | (u16(k + 2) << 16)) >>> 0 : u32be(b, k));
			const ifd = t + u32(t + 4);
			const n = u16(ifd);
			for (let e = 0; e < n; e++) {
				const at = ifd + 2 + e * 12;
				if (at + 10 > b.length) break;
				if (u16(at) === 0x0112) {
					const o = u16(at + 8);
					return o >= 1 && o <= 8 ? o : 1;
				}
			}
			return 1;
		}
		if (marker === 0xda) break;
		i += 2 + len;
	}
	return 1;
}

async function decode(bytes: Uint8Array, type: string): Promise<Rgba> {
	const claimed = claimedSize(bytes, type);
	if (claimed && claimed.width * claimed.height > MAX_PIXELS) throw new Error('too_large');
	switch (type) {
		case 'image/jpeg':
			return jpeg.decode(bytes, {
				useTArray: true,
				formatAsRGBA: true,
				maxResolutionInMP: MAX_PIXELS / 1_000_000,
				maxMemoryUsageInMB: 512
			});
		case 'image/png':
			return PNG.sync.read(Buffer.from(bytes));
		case 'image/gif': {
			const gif = new GifReader(Buffer.from(bytes));
			if (gif.width * gif.height > MAX_PIXELS) throw new Error('too_large');
			const data = new Uint8Array(gif.width * gif.height * 4);
			gif.decodeAndBlitFrameRGBA(0, data);
			return { width: gif.width, height: gif.height, data };
		}
		case 'image/webp': {
			await readyWebp();
			const img = await decodeWebp(bytes.slice().buffer as ArrayBuffer);
			return { width: img.width, height: img.height, data: img.data };
		}
		default:
			throw new Error('unsupported');
	}
}

/**
 * Shrinks to fit `size` by averaging each target pixel's source area (a box filter: sharp enough
 * for a tile), turns it by the EXIF orientation and lays transparency on white, as JPEG keeps none.
 */
export function shrink(src: Rgba, size: number, orientation = 1): Rgba {
	const scale = Math.min(1, size / Math.max(src.width, src.height));
	const w = Math.max(1, Math.round(src.width * scale));
	const h = Math.max(1, Math.round(src.height * scale));
	const out = new Uint8Array(w * h * 4);
	const sx = src.width / w;
	const sy = src.height / h;
	for (let y = 0; y < h; y++) {
		const y0 = Math.floor(y * sy);
		const y1 = Math.max(y0 + 1, Math.floor((y + 1) * sy));
		for (let x = 0; x < w; x++) {
			const x0 = Math.floor(x * sx);
			const x1 = Math.max(x0 + 1, Math.floor((x + 1) * sx));
			let r = 0;
			let g = 0;
			let b = 0;
			let n = 0;
			for (let yy = y0; yy < y1; yy++)
				for (let xx = x0; xx < x1; xx++) {
					const k = (yy * src.width + xx) * 4;
					const a = src.data[k + 3] / 255;
					r += src.data[k] * a + 255 * (1 - a);
					g += src.data[k + 1] * a + 255 * (1 - a);
					b += src.data[k + 2] * a + 255 * (1 - a);
					n++;
				}
			const o = (y * w + x) * 4;
			out[o] = r / n;
			out[o + 1] = g / n;
			out[o + 2] = b / n;
			out[o + 3] = 255;
		}
	}
	return orient({ width: w, height: h, data: out }, orientation);
}

/** Applies an EXIF orientation (2-8: mirrored and/or turned) so the picture stands upright. */
function orient(img: Rgba, o: number): Rgba {
	if (o <= 1 || o > 8) return img;
	const { width: w, height: h, data } = img;
	const swap = o >= 5;
	const W = swap ? h : w;
	const H = swap ? w : h;
	const out = new Uint8Array(W * H * 4);
	for (let y = 0; y < h; y++)
		for (let x = 0; x < w; x++) {
			// where source (x, y) lands in the upright picture
			const [X, Y] = [
				[x, y],
				[x, y],
				[w - 1 - x, y],
				[w - 1 - x, h - 1 - y],
				[x, h - 1 - y],
				[y, x],
				[h - 1 - y, x],
				[h - 1 - y, w - 1 - x],
				[y, w - 1 - x]
			][o];
			out.set(data.subarray((y * w + x) * 4, (y * w + x) * 4 + 4), (Y * W + X) * 4);
		}
	return { width: W, height: H, data: out };
}

/**
 * A JPEG thumbnail of a stored image (png, jpeg, webp, gif), or null when the type is not one of
 * those or the bytes cannot be read.
 */
export async function makeThumbnail(
	bytes: Uint8Array,
	type: string
): Promise<{ bytes: Uint8Array; type: 'image/jpeg'; width: number; height: number } | null> {
	try {
		const img = await decode(bytes, type);
		const o = type === 'image/jpeg' ? orientationOf(bytes) : 1;
		const small = shrink(img, THUMB_SIZE, o);
		const { data } = jpeg.encode(small, QUALITY);
		return {
			bytes: new Uint8Array(data),
			type: 'image/jpeg',
			width: small.width,
			height: small.height
		};
	} catch {
		return null;
	}
}
