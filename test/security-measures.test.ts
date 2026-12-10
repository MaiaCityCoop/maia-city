// I-178: the security measures of I-175's first slice see what they claim to see. Each measure is run
// on a throwaway tree holding one violation per shape it counts (it must find every one, with file
// and line) and the safe forms next to them (it must find none of those), then on this repository.
import { describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

const ROOT = resolve(import.meta.dir, '..');

type Run = { count: number; log: string };
const measure = (name: string, cwd = ROOT): Run => {
	const r = Bun.spawnSync(['bun', join(ROOT, 'gates/arch', `${name}.ts`)], { cwd });
	return { count: Number(r.stdout.toString().trim()), log: r.stderr.toString() };
};

/** A tree of files under a fresh folder; returns the folder. */
const tree = (files: Record<string, string>, git = false): string => {
	const dir = mkdtempSync(join(tmpdir(), 'i178-'));
	for (const [path, text] of Object.entries(files)) {
		mkdirSync(dirname(join(dir, path)), { recursive: true });
		writeFileSync(join(dir, path), text);
	}
	if (git) {
		Bun.spawnSync(['git', 'init', '-q'], { cwd: dir });
		Bun.spawnSync(['git', 'add', '.'], { cwd: dir });
	}
	return dir;
};
const on = (files: Record<string, string>, name: string, git = false): Run => {
	const dir = tree(files, git);
	try {
		return measure(name, dir);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
};

describe('rule 19: values never enter SQL as text', () => {
	test('a value interpolated into a query is found, constant fragments are not', () => {
		const r = on(
			{
				'api/ops/x.ts': [
					'const COLUMNS = `id, title`;',
					'const LIST = { a: (s: string) => `x` };',
					'export const bad = (db: any, id: string, kind: string) => {',
					'  db.query(`SELECT ${COLUMNS} FROM intent WHERE id = ${id}`);',
					'  const sql = `DELETE FROM intent WHERE kind = ${kind}`;',
					'  db.query(`SELECT ${COLUMNS} FROM intent WHERE ${LIST[kind]} AND id = $1`, [id]);',
					'};'
				].join('\n')
			},
			'sql-interpolation'
		);
		expect(r.count).toBe(2);
		expect(r.log).toContain('api/ops/x.ts:4 SQL interpolates ${id}');
		expect(r.log).toContain('api/ops/x.ts:5 SQL interpolates ${kind}');
		expect(r.log).toContain('$n parameter');
	});
	test('this repository has none', () => expect(measure('sql-interpolation').count).toBe(0));
});

describe('rule 20: no credential in the repository', () => {
	test('a key in tracked code is found; a named made-up value in a test is not', () => {
		const r = on(
			{
				'scripts/deploy.ts': `const token = 'ghp_${'a1'.repeat(18)}';\n`,
				'api/x.ts': `export const url = 'postgres://app:hunter2hunter2@db.example.com/app';\n`,
				'gates/x.test.ts': `const SECRET = 'gate-secret-0123456789abcdef';\nconst k = 'AKIA' + 'A'.repeat(16);\n`
			},
			'secrets-in-code',
			true
		);
		expect(r.count).toBe(2);
		expect(r.log).toContain('scripts/deploy.ts:1 looks like a credential');
		expect(r.log).toContain('api/x.ts:1 looks like a credential');
		expect(r.log).toContain('api/config.ts');
	});
	// I-426: each key format this city holds, planted whole, is counted, in code and in a test file
	// alike: a *.test.ts is no hiding place for a real key.
	const PLANTED: Record<string, string> = {
		'api/polar.ts': `const k = 'polar_oat_${'Ab3'.repeat(12)}';`,
		'api/polar-pat.ts': `const k = 'polar_pat_${'Ab3'.repeat(12)}';`,
		'api/hook.ts': `const s = 'whsec_${'Zm9v'.repeat(8)}';`,
		'scripts/neon.ts': `const k = 'napi_${'a1b2'.repeat(16)}';`,
		'api/mail.ts': `headers['X-Postmark-Server-Token'] = '${'0f1e2d3c'}-1a2b-4c3d-8e9f-${'0a1b2c3d4e5f'}';`,
		'api/aws.test.ts': `const k = 'AKIA${'B'.repeat(16)}';`,
		'gates/polar.test.ts': `const k = 'polar_oat_${'Cd4'.repeat(12)}';`,
		'gates/neon.test.ts': `const k = 'napi_${'c3d4'.repeat(16)}';`
	};
	test.each(Object.entries(PLANTED))('a key planted in %s is found', (path, line) => {
		const r = on({ [path]: `${line}\n` }, 'secrets-in-code', true);
		expect(r.count).toBe(1);
		expect(r.log).toContain(`${path}:1 looks like a credential`);
	});
	test('an id that is only a UUID is not a Postmark token', () => {
		const r = on(
			{ 'api/x.ts': `const intent = '${'c2e8686e'}-7f18-43f2-bc70-8b47eb41d214';\n` },
			'secrets-in-code',
			true
		);
		expect(r.count).toBe(0);
	});
	test('this repository has none', () => expect(measure('secrets-in-code').count).toBe(0));
});

describe('rule 22: no unsanitized HTML', () => {
	test('{@html} outside the renderer and raw DOM writes are found', () => {
		const r = on(
			{
				'src/lib/Markdown.svelte': '<div>{@html html}</div>\n',
				'src/lib/Policy.svelte':
					"<script>import u from './p.html?url';</script>\n<div>{@html policy}</div>\n",
				'src/lib/Comment.svelte': '<p>{@html comment.body}</p>\n',
				'src/lib/dom.ts': 'export const put = (e: HTMLElement, s: string) => (e.innerHTML = s);\n'
			},
			'unsafe-html'
		);
		expect(r.count).toBe(2);
		expect(r.log).toContain('src/lib/Comment.svelte:1 {@html}');
		expect(r.log).toContain('src/lib/dom.ts:1 raw DOM HTML write');
		expect(r.log).toContain('<Markdown text={...} />');
	});
	test('this repository has none', () => expect(measure('unsafe-html').count).toBe(0));
});

describe('rule 23: no code built from text', () => {
	test('eval, new Function, string timers and node:vm are found', () => {
		const r = on(
			{
				'api/x.ts': [
					'export const a = (s: string) => eval(s);',
					"export const b = new Function('a', 'return a');",
					"setTimeout('tick()', 10);",
					"import vm from 'node:vm';",
					'// eval(s) in a comment does not count',
					'export const c = (o: { eval: () => 1 }) => o.eval();'
				].join('\n')
			},
			'dynamic-code'
		);
		expect(r.count).toBe(4);
		expect(r.log).toContain('api/x.ts:1 eval()');
		expect(r.log).toContain('api/x.ts:2 new Function()');
		expect(r.log).toContain('api/x.ts:3 a timer given a string');
		expect(r.log).toContain('api/x.ts:4 node:vm');
	});
	test('this repository has none', () => expect(measure('dynamic-code').count).toBe(0));
});

describe('rule 18: no credentials or personal data in logs', () => {
	test('a logged token or email is found; the words of a message are not', () => {
		const r = on(
			{
				'api/x.ts': [
					'export const a = (token: string, user: { email: string; id: string }) => {',
					'  console.log("token refreshed for", user.id);',
					'  console.log(`sent to ${user.email}`);',
					'  console.error("bad", { token });',
					'  console.log(`skip: the secret ${name} is not set`);',
					'};'
				].join('\n')
			},
			'sensitive-logs'
		);
		expect(r.count).toBe(2);
		expect(r.log).toContain('api/x.ts:3 logs email');
		expect(r.log).toContain('api/x.ts:4 logs token');
	});
	test('this repository has none', () => expect(measure('sensitive-logs').count).toBe(0));
});

describe('rule 17: outside data is checked by a schema', () => {
	test('cast JSON and request bodies past the op doors are found', () => {
		const r = on(
			{
				'api/routes/x.ts': [
					'export const a = (raw: string) => JSON.parse(raw) as { id: string };',
					'export const b = (raw: string) => JSON.parse(raw) as unknown;',
					'export const c = async (c: any) => handle(await c.req.json());',
					'export const d = async (c: any) => runOp("x", await c.req.json().catch(() => ({})), u);'
				].join('\n')
			},
			'unchecked-input'
		);
		expect(r.count).toBe(2);
		expect(r.log).toContain('api/routes/x.ts:1 casts parsed JSON');
		expect(r.log).toContain('api/routes/x.ts:3 uses a request body');
	});
	test('this repository has none (locked at 0 by I-244)', () =>
		expect(measure('unchecked-input').count).toBe(0));
});
