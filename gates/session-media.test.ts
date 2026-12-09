// I-54: images and artifacts from a Claude session land on the intent it holds, as artifacts.
// The maia mod uploads them itself (blob.put, then artifact.add): the bytes never pass through
// the model. A visible switch in the /maia pane turns it off; a session without a claim, or
// with the switch off, sends nothing; items over 5 MB are skipped and said so.
import { afterAll, beforeAll, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';

import type { User } from '../api/identity';
import {
	MAX_MEDIA,
	artifactLinks,
	attachMedia,
	findImages,
	mediaTypeOf,
	type MediaCall
} from '../mods/maia/hooks/media';

const held = { intent: 'i-54', name: 'I-54', token: 2 };
const png = Buffer.from('a fake png').toString('base64');

function board() {
	const calls: MediaCall[] = [];
	let n = 0;
	const exec = async (c: MediaCall[]) => {
		calls.push(...c);
		return c.map((x) => (x.op === 'blob.put' ? { hash: String(++n).padStart(64, '0') } : {}));
	};
	return { calls, exec };
}

test('an item is stored as a blob, then linked to the held intent by its hash', async () => {
	const b = board();
	const out = await attachMedia(b.exec, held, true, [
		{ base64: png, mediaType: 'image/png', title: 'Pasted image' }
	]);
	expect(b.calls).toEqual([
		{ op: 'blob.put', input: { base64: png, contentType: 'image/png' } },
		{
			op: 'artifact.add',
			input: {
				intent: 'i-54',
				kind: 'image',
				title: 'Pasted image',
				blob_hash: '0'.repeat(63) + '1'
			}
		}
	]);
	expect(out.attached).toBe(1);
});

test('nothing is sent without a claim or with the switch off', async () => {
	const item = { base64: png, mediaType: 'image/png', title: 'Screenshot' };
	for (const [claim, on] of [
		[null, true],
		[held, false]
	] as const) {
		const b = board();
		const out = await attachMedia(b.exec, claim, on, [item]);
		expect(b.calls).toEqual([]);
		expect(out.attached).toBe(0);
	}
});

test('an item over 5 MB is skipped and named; the same bytes are sent once', async () => {
	const b = board();
	const big = 'A'.repeat(Math.ceil(((MAX_MEDIA + 3) * 4) / 3));
	const seen = new Set<string>();
	const item = { base64: png, mediaType: 'image/png', title: 'Again' };
	const out = await attachMedia(
		b.exec,
		held,
		true,
		[{ base64: big, mediaType: 'video/mp4', title: 'Recording' }, item, item],
		seen
	);
	expect(out.skipped).toEqual(['Recording']);
	expect(out.attached).toBe(1);
	expect(b.calls.filter((c) => c.op === 'blob.put')).toHaveLength(1);
	await attachMedia(b.exec, held, true, [item], seen);
	expect(b.calls.filter((c) => c.op === 'blob.put')).toHaveLength(1);
});

test('a non-image file is a file artifact', async () => {
	const b = board();
	await attachMedia(b.exec, held, true, [
		{ base64: png, mediaType: 'application/pdf', title: 'report.pdf' }
	]);
	expect(b.calls[1].input?.kind).toBe('file');
});

test('screenshots are found in tool results of every shape', () => {
	const mcp = {
		content: [
			{ type: 'text', text: 'ok' },
			{ type: 'image', data: png, mimeType: 'image/png' }
		]
	};
	const api = [{ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: png } }];
	const read = { type: 'image', file: { base64: png, type: 'image/webp' } };
	expect(findImages(mcp)).toEqual([{ base64: png, mediaType: 'image/png' }]);
	expect(findImages(api)).toEqual([{ base64: png, mediaType: 'image/jpeg' }]);
	expect(findImages(read)).toEqual([{ base64: png, mediaType: 'image/webp' }]);
	expect(findImages({ result: 'no image here', type: 'image' })).toEqual([]);
});

test('a published artifact becomes a link, from the publish tools only', () => {
	const ran = {
		content: [
			{ type: 'text', text: '{"url":"https://claude.ai/artifacts/abc-123","title":"Plan"}' }
		]
	};
	expect(artifactLinks('mcp__claude-artifacts__publish_version', ran)).toEqual([
		'https://claude.ai/artifacts/abc-123'
	]);
	expect(artifactLinks('mcp__claude-artifacts__read_artifact', ran)).toEqual([]);
	expect(mediaTypeOf('/x/shot.PNG')).toBe('image/png');
	expect(mediaTypeOf('/x/notes.bin')).toBe('application/octet-stream');
});

test('the mod wires it: pasted images, tool screenshots, sent files, artifacts, a switch', () => {
	const src = readFileSync(new URL('../mods/maia/hooks/register.tsx', import.meta.url), 'utf8');
	expect(src).toMatch(/from '\.\/media'/);
	expect(src).toMatch(/\$\.prompt\.media\(/);
	expect(src).toMatch(/findImages\(/);
	expect(src).toMatch(/artifactLinks\(/);
	expect(src).toMatch(/SendUserFile/);
	expect(src).toMatch(/key="media"/);
});

// The board accepts an image artifact on an intent.
let stop = async () => {};
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let runOp: (name: string, input: unknown, user: User) => Promise<any>;
const admin: User = { id: 'u-media', name: 'Ada', role: 'admin', liveRole: 'admin', agent: true };
beforeAll(async () => {
	const { startLocal } = await import('../api/local');
	const local = await startLocal({
		dataDir: 'memory://',
		apiUrl: 'http://localhost:0',
		filesDir: `/tmp/maia-media-${process.pid}`
	});
	stop = local.stop;
	({ runOp } = await import('../api/ops'));
});
afterAll(() => stop());

test('live stores an image artifact on the intent', async () => {
	const i = await runOp('intent.create', { title: 'Has a screenshot' }, admin);
	const { hash } = await runOp('blob.put', { base64: png, contentType: 'image/png' }, admin);
	await runOp(
		'artifact.add',
		{ intent: i.id, kind: 'image', title: 'Screenshot', blob_hash: hash },
		admin
	);
	const got = await runOp('intent.get', { intent: i.id }, admin);
	expect(
		got.artifacts.map((r: { kind: string; blob_hash: string }) => [r.kind, r.blob_hash])
	).toEqual([['image', hash]]);
});
