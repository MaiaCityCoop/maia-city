// I-81: a promotion lands. 2026-12-07: 'gh pr merge --auto' failed with 'Pull request is in clean
// status' because promotion PR #204 was already green, so auto-merge could not be turned on, the
// run failed, and #204 sat open while next waited for its content. Now a PR that is already green
// is merged at once, a PR an earlier run left open is landed by the next run, and a signed release
// starts its promotion from the signature itself (release-signed), with the schedule as fallback.
import { afterAll, beforeAll, expect, test } from 'bun:test';
import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { readFileSync } from 'node:fs';

import type { CiClaims } from '../api/ci';
import type { User } from '../api/identity';
import { landOpen, landPr } from '../scripts/promote';

type Call = string[];
/** A stand-in for gh: answers each command from a list of rules, and records the calls. */
function fakeGh(rules: { match: RegExp; code?: number; out?: string; err?: string }[]) {
	const calls: Call[] = [];
	const sh = (cmd: string[]) => {
		calls.push(cmd);
		const r = rules.find((x) => x.match.test(cmd.join(' ')));
		return { code: r?.code ?? 0, out: r?.out ?? '', err: r?.err ?? '' };
	};
	return { calls, sh };
}

/** I-163: GitHub says the PR still waits on checks. */
const waiting = { match: /pr view/, out: 'BLOCKED' };

test('a PR that is not green yet gets auto-merge with a merge commit', async () => {
	const gh = fakeGh([waiting]);
	expect(await landPr(gh.sh, 204)).toBe('auto');
	expect(gh.calls.at(-1)).toEqual([
		'gh',
		'pr',
		'merge',
		'204',
		'--auto',
		'--merge',
		'--delete-branch'
	]);
});

test("a PR that is already green ('clean status') is merged at once", async () => {
	const gh = fakeGh([
		waiting,
		{
			match: /--auto/,
			code: 1,
			err: 'GraphQL: Pull request Pull request is in clean status (enablePullRequestAutoMerge)'
		}
	]);
	expect(await landPr(gh.sh, 204)).toBe('merged');
	expect(gh.calls.at(-1)).toEqual(['gh', 'pr', 'merge', '204', '--merge', '--delete-branch']);
});

test('any other refusal still fails the run', async () => {
	const gh = fakeGh([
		waiting,
		{ match: /--auto/, code: 1, err: 'GraphQL: Artifact not accessible' }
	]);
	await expect(landPr(gh.sh, 204)).rejects.toThrow(/not accessible/);
});

test('a promotion an earlier run left open is landed by the next run', async () => {
	const open = fakeGh([{ match: /pr list/, out: '204' }, waiting]);
	expect(await landOpen(open.sh, 'promote/next-abc1234')).toEqual({ pr: 204, landed: 'auto' });
	expect(open.calls[0]).toEqual(
		expect.arrayContaining(['gh', 'pr', 'list', '--head', 'promote/next-abc1234'])
	);
	const none = fakeGh([{ match: /pr list/, out: '' }]);
	expect(await landOpen(none.sh, 'promote/next-abc1234')).toBeNull();
});

test('the promote job uses both', () => {
	const run = readFileSync('scripts/promote-run.ts', 'utf8');
	expect(run).toMatch(/landPr\(/);
	expect(run).toMatch(/landOpen\(/);
});

// The signature starts the promotion: release.sign sends 'release-signed' with the signed commit.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let run: (name: string, input: object, user: User) => Promise<any>;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let ci: (name: string, input: object, claims: CiClaims) => Promise<any>;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let sql: (q: string, p?: unknown[]) => Promise<any[]>;
let origin = '';
let rpID = '';
let stop = async () => {};
const dispatched: { event: string; payload: Record<string, unknown> }[] = [];
let dispatchFails = false;
const person: User = { id: 'u-sig', name: 'Sam', role: 'admin', liveRole: 'admin', agent: false };

beforeAll(async () => {
	const { startLocal } = await import('../api/local');
	const local = await startLocal({
		dataDir: 'memory://',
		apiUrl: 'http://localhost:0',
		filesDir: `/tmp/maia-lands-${process.pid}`
	});
	stop = local.stop;
	const ops = await import('../api/ops');
	run = (name, input, user) => ops.runOp(name, input, user);
	ci = (name, input, claims) => ops.runCiOp(name, input, claims);
	const { getAdapters } = await import('../api/adapters');
	sql = (q, p = []) => getAdapters().db.query(q, p);
	const { config } = await import('../api/config');
	origin = config.passkeyOrigins[0]!;
	rpID = config.rpID;
	const { setForge } = await import('../api/forge');
	setForge({
		check: async () => {},
		pulls: async () => ({}),
		dispatch: async (event: string, payload: Record<string, unknown>) => {
			if (dispatchFails) throw new Error('github /dispatches: 403');
			dispatched.push({ event, payload });
		}
	});
	await sql(`CREATE TABLE IF NOT EXISTS passkey (
		id text PRIMARY KEY, name text, "publicKey" text NOT NULL, "userId" text NOT NULL,
		"credentialID" text NOT NULL, counter integer NOT NULL, "deviceType" text, "backedUp" boolean,
		transports text, "createdAt" timestamptz, aaguid text)`);
});
afterAll(() => stop());

const b64u = (b: Buffer | Uint8Array) => Buffer.from(b).toString('base64url');

/** A software passkey stored the way Better Auth stores one. */
async function passkey(user: User, credential: string) {
	const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
	const jwk = publicKey.export({ format: 'jwk' });
	const cose = Buffer.concat([
		Buffer.from([0xa5, 0x01, 0x02, 0x03, 0x26, 0x20, 0x01, 0x21, 0x58, 0x20]),
		Buffer.from(jwk.x!, 'base64url'),
		Buffer.from([0x22, 0x58, 0x20]),
		Buffer.from(jwk.y!, 'base64url')
	]);
	await sql(
		`INSERT INTO passkey (id, "publicKey", "userId", "credentialID", counter) VALUES ($1, $2, $3, $4, 0)`,
		[`pk-${credential}`, cose.toString('base64'), user.id, credential]
	);
	let counter = 0;
	return (challenge: string) => {
		const authData = Buffer.concat([
			createHash('sha256').update(rpID).digest(),
			Buffer.from([0x05]),
			Buffer.from([0, 0, 0, ++counter])
		]);
		const clientDataJSON = Buffer.from(
			JSON.stringify({ type: 'webauthn.get', challenge, origin, crossOrigin: false })
		);
		const signed = Buffer.concat([authData, createHash('sha256').update(clientDataJSON).digest()]);
		return {
			id: credential,
			rawId: credential,
			type: 'public-key',
			clientExtensionResults: {},
			response: {
				authenticatorData: b64u(authData),
				clientDataJSON: b64u(clientDataJSON),
				signature: b64u(sign('sha256', signed, { key: privateKey, dsaEncoding: 'der' }))
			}
		};
	};
}

const next = (sha: string): CiClaims => ({
	sha,
	ref: 'refs/heads/next',
	pr: null,
	event: 'push',
	branch: 'next',
	runId: `r-${sha[0]}`
});

/** A release for this next commit, opened the way the pipeline opens one. */
async function release(title: string, merge: string, nextSha: string) {
	const i = await run('intent.create', { title }, person);
	const ready = (await import('../src/lib/stages')).STATES.includes('testing' as never)
		? 'testing'
		: 'merged';
	await sql(`UPDATE intent SET state = $3, merge_sha = $2 WHERE id = $1`, [i.id, merge, ready]);
	await ci('state.propose', { shas: [merge] }, next(nextSha));
	return (await run('release.pending', {}, person)).id as string;
}

test('signing a release starts its promotion to live at once', async () => {
	const sam = await passkey(person, 'cred-sig');
	const id = await release('Ships', 'a'.repeat(40), '1'.repeat(40));
	const opts = await run('release.challenge', { release: id }, person);
	await run('release.sign', { release: id, response: sam(opts.challenge) }, person);
	expect(dispatched).toEqual([{ event: 'release-signed', payload: { sha: '1'.repeat(40) } }]);
});

test('a failed dispatch does not undo the signature; the schedule picks it up', async () => {
	dispatchFails = true;
	const sam = await passkey(person, 'cred-sig2');
	const id = await release('Ships later', 'b'.repeat(40), '2'.repeat(40));
	const opts = await run('release.challenge', { release: id }, person);
	const r = await run('release.sign', { release: id, response: sam(opts.challenge) }, person);
	expect(r.signed_by).toBe('Sam');
	expect((await run('release.pending', {}, person)) ?? null).toBeNull();
	const wf = readFileSync('.github/workflows/promote.yml', 'utf8');
	expect(wf).toMatch(/schedule:/);
});
