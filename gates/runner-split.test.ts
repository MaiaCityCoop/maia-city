// G (I-53) PR code never shares a job with the reporting token. The runner used to install and
// test the PR in the job that holds id-token: write, so PR code (an install script, a test) could
// mint the token and report anything. On a PR the runner now plans and reports in jobs that check
// out only main's runner, and measures in a job without id-token; the reporter re-reads the plan
// with its own token and reports only planned gates.
//
// I-411: the workflow is read, not substring-matched. A job's permissions are normalised
// (`write-all`, or the workflow's when the job has none), and a job's `if` is parsed and evaluated
// per event: a job counts as PR-free only when its condition is false on every PR event.
import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';

type Step = {
	uses?: string;
	run?: string;
	with?: Record<string, string>;
	'working-directory'?: string;
};
type Perms = string | Record<string, string> | undefined;
type Job = {
	if?: string;
	needs?: string | string[];
	permissions?: Perms;
	steps?: Step[];
};
type Workflow = { permissions?: Perms; jobs: Record<string, Job> };

/** The events a PR (or its merge queue) can start the runner with. */
const PR_EVENTS = ['pull_request', 'pull_request_target', 'merge_group'];

/** Whether a permissions block grants id-token: write. `write-all` grants every scope. */
const grantsToken = (p: Perms) =>
	p === 'write-all' || (typeof p === 'object' && p !== null && p['id-token'] === 'write');

/** A job's effective permissions: its own, or the workflow's when it sets none. */
const perms = (wf: Workflow, j: Job): Perms =>
	j.permissions === undefined ? wf.permissions : j.permissions;

// --- the `if` expression -------------------------------------------------------------------------
// GitHub's expression syntax, as far as a job condition uses it: literals, context paths, function
// calls, ! == != < <= > >= && || and parentheses. It is evaluated with github.event_name fixed and
// every other value unknown (three-valued: true, false, null). Anything it cannot read is unknown,
// so a condition it does not understand counts as one that may run (fail closed).

type Tok = { t: 'str' | 'num' | 'id' | 'op'; v: string };
type Node =
	| { k: 'lit'; v: string | number | boolean | null }
	| { k: 'path'; v: string }
	| { k: 'call'; name: string; args: Node[] }
	| { k: 'not'; e: Node }
	| { k: 'bin'; op: string; l: Node; r: Node };

function lex(src: string): Tok[] {
	const out: Tok[] = [];
	let i = 0;
	while (i < src.length) {
		const c = src[i];
		if (/\s/.test(c)) i++;
		else if (c === "'") {
			let s = '';
			i++;
			for (;;) {
				if (i >= src.length) throw new Error('unterminated string');
				if (src[i] === "'" && src[i + 1] === "'") {
					s += "'";
					i += 2;
				} else if (src[i] === "'") break;
				else s += src[i++];
			}
			i++;
			out.push({ t: 'str', v: s });
		} else if (/[0-9]/.test(c)) {
			const m = /^[0-9][0-9.xa-fA-FeE+-]*/.exec(src.slice(i))!;
			out.push({ t: 'num', v: m[0] });
			i += m[0].length;
		} else if (/[A-Za-z_]/.test(c)) {
			const m = /^[A-Za-z_][\w-]*(\.[\w-]+|\.\*|\[[^\]]*\])*/.exec(src.slice(i))!;
			out.push({ t: 'id', v: m[0] });
			i += m[0].length;
		} else {
			const op = ['&&', '||', '==', '!=', '<=', '>='].find((o) => src.startsWith(o, i)) ?? c;
			if (!['&&', '||', '==', '!=', '<=', '>=', '<', '>', '!', '(', ')', ','].includes(op))
				throw new Error(`unexpected ${op}`);
			out.push({ t: 'op', v: op });
			i += op.length;
		}
	}
	return out;
}

function parseIf(src: string): Node {
	const s = src.trim().replace(/^\$\{\{([\s\S]*)\}\}$/, '$1');
	const toks = lex(s);
	let p = 0;
	const peek = (v: string) => toks[p]?.t === 'op' && toks[p].v === v;
	const eat = (v: string) => {
		if (!peek(v)) throw new Error(`expected ${v}`);
		p++;
	};
	const or = (): Node => {
		let l = and();
		while (peek('||')) {
			p++;
			l = { k: 'bin', op: '||', l, r: and() };
		}
		return l;
	};
	const and = (): Node => {
		let l = cmp();
		while (peek('&&')) {
			p++;
			l = { k: 'bin', op: '&&', l, r: cmp() };
		}
		return l;
	};
	const cmp = (): Node => {
		let l = unary();
		while (['==', '!=', '<', '<=', '>', '>='].some(peek)) {
			const op = toks[p++].v;
			l = { k: 'bin', op, l, r: unary() };
		}
		return l;
	};
	const unary = (): Node => {
		if (!peek('!')) return atom();
		p++;
		return { k: 'not', e: unary() };
	};
	const atom = (): Node => {
		const tok = toks[p++];
		if (!tok) throw new Error('unexpected end');
		if (tok.t === 'op' && tok.v === '(') {
			const e = or();
			eat(')');
			return e;
		}
		if (tok.t === 'str') return { k: 'lit', v: tok.v };
		if (tok.t === 'num') return { k: 'lit', v: Number(tok.v) };
		if (tok.t === 'id') {
			if (tok.v === 'true' || tok.v === 'false') return { k: 'lit', v: tok.v === 'true' };
			if (tok.v === 'null') return { k: 'lit', v: null };
			if (peek('(')) {
				p++;
				const args: Node[] = [];
				if (!peek(')')) for (args.push(or()); peek(','); p++) args.push(or());
				eat(')');
				return { k: 'call', name: tok.v.toLowerCase(), args };
			}
			return { k: 'path', v: tok.v };
		}
		throw new Error(`unexpected ${tok.v}`);
	};
	const e = or();
	if (p !== toks.length) throw new Error(`unexpected ${toks[p].v}`);
	return e;
}

type V = string | number | boolean | null | undefined; // undefined: unknown
type B = boolean | null; // null: unknown

/** Truthiness of a value, null when unknown. */
const truth = (v: V): B => (v === undefined ? null : Boolean(v) && v !== 0);

function value(n: Node, event: string): V {
	if (n.k === 'lit') return n.v;
	if (n.k === 'path') return n.v === 'github.event_name' ? event : undefined;
	if (n.k === 'call') return undefined; // always(), success(), contains() ...: unknown
	const b = cond(n, event);
	return b === null ? undefined : b;
}

/** Whether the expression holds when github.event_name is `event`; null when it cannot tell. */
function cond(n: Node, event: string): B {
	if (n.k === 'not') {
		const b = cond(n.e, event);
		return b === null ? null : !b;
	}
	if (n.k === 'bin' && (n.op === '&&' || n.op === '||')) {
		const l = cond(n.l, event);
		const r = cond(n.r, event);
		if (n.op === '&&') return l === false || r === false ? false : l && r ? true : null;
		return l === true || r === true ? true : l === false && r === false ? false : null;
	}
	if (n.k === 'bin' && (n.op === '==' || n.op === '!=')) {
		const l = value(n.l, event);
		const r = value(n.r, event);
		if (l === undefined || r === undefined) return null;
		const eq =
			typeof l === 'string' && typeof r === 'string'
				? l.toLowerCase() === r.toLowerCase()
				: l === r;
		return n.op === '==' ? eq : !eq;
	}
	if (n.k === 'bin') return null;
	return truth(value(n, event));
}

/** Whether a job may run on this event. A missing condition runs always; an unreadable one may. */
const mayRun = (j: Job, event: string) => {
	if (j.if === undefined || j.if === null || String(j.if).trim() === '') return true;
	try {
		return cond(parseIf(String(j.if)), event) !== false;
	} catch {
		return true;
	}
};
/** True only when the job cannot run on any PR event. */
const prFree = (j: Job) => PR_EVENTS.every((e) => !mayRun(j, e));
const onPr = (j: Job) => mayRun(j, 'pull_request');

/** Checks out anything but main's runner, or runs a command in it. */
const touchesCommit = (j: Job) =>
	(j.steps ?? []).some(
		(s) =>
			(s.uses?.startsWith('actions/checkout') &&
				!(s.with?.repository === 'MaiaCityCoop/maia.city' && s.with?.ref === 'main')) ||
			s['working-directory'] === 'ws' ||
			/\bws\b/.test(s.run ?? '')
	);
const runs = (j: Job, flag: string) => (j.steps ?? []).some((s) => (s.run ?? '').includes(flag));

/** The jobs that hold the token, may run on a PR and touch the commit under test. */
function leaks(wf: Workflow): string[] {
	return Object.entries(wf.jobs)
		.filter(([, j]) => grantsToken(perms(wf, j)) && !prFree(j) && touchesCommit(j))
		.map(([name]) => name);
}

const wf = Bun.YAML.parse(readFileSync('.github/workflows/gate-runner.yml', 'utf8')) as Workflow;
const jobs = Object.entries(wf.jobs);

test('no job inherits id-token from the workflow', () => {
	expect(grantsToken(wf.permissions)).toBe(false);
	expect(wf.permissions).toBeDefined();
});

test("every job holding the token on a PR runs only main's runner", () => {
	expect(leaks(wf)).toEqual([]);
});

test('a PR is measured without the token, then reported with it', () => {
	const measure = jobs.find(([, j]) => onPr(j) && runs(j, '--measure'));
	const report = jobs.find(([, j]) => onPr(j) && runs(j, '--report'));
	expect(measure).toBeDefined();
	expect(report).toBeDefined();
	expect(grantsToken(perms(wf, measure![1]))).toBe(false);
	expect(measure![1].permissions).toBeDefined();
	expect(grantsToken(perms(wf, report![1]))).toBe(true);
	expect([report![1].needs].flat()).toContain(measure![0]);
});

test('the reading is not fooled: write-all, inherited grants and PR disjuncts are caught', () => {
	const ws = [{ run: 'cd ws && bun test' }];
	const wrap = (e: string) => `\${{ ${e} }}`;
	const fixture = (jobs: Record<string, Job>, permissions?: Perms): Workflow => ({
		permissions,
		jobs
	});
	// write-all is id-token: write
	expect(
		leaks(
			fixture({
				a: { if: "github.event_name == 'pull_request'", permissions: 'write-all', steps: ws }
			})
		)
	).toEqual(['a']);
	// a job without permissions inherits the workflow's
	expect(leaks(fixture({ a: { steps: ws } }, { 'id-token': 'write' }))).toEqual(['a']);
	expect(leaks(fixture({ a: { steps: ws } }, 'write-all'))).toEqual(['a']);
	// a push disjunct does not make a PR disjunct push-only
	const tok = { 'id-token': 'write' };
	for (const cond of [
		"github.event_name == 'push' || github.event_name == 'pull_request'",
		wrap("github.event_name == 'push' || github.event_name == 'merge_group'"),
		"github.event_name != 'push'",
		"!(github.event_name == 'push')",
		"always() || github.event_name == 'push'",
		"contains('push', github.event_name)",
		"github.event_name == 'push' &&& x"
	])
		expect({
			cond,
			leaks: leaks(fixture({ a: { if: cond, permissions: tok, steps: ws } }))
		}).toEqual({ cond, leaks: ['a'] });
	// what really is PR-free stays allowed
	for (const cond of [
		"github.event_name == 'push'",
		"always() && github.event_name == 'push' && needs.x.result == 'success'",
		"github.event_name == 'push' || (github.event_name == 'workflow_dispatch' && github.ref == 'refs/heads/main')",
		wrap("github.event_name == 'PUSH'")
	])
		expect({
			cond,
			leaks: leaks(fixture({ a: { if: cond, permissions: tok, steps: ws } }))
		}).toEqual({ cond, leaks: [] });
	// a job without the token, or that touches only main's runner, is fine
	expect(
		leaks(fixture({ a: { permissions: { contents: 'read' }, steps: ws } }, { contents: 'read' }))
	).toEqual([]);
	expect(grantsToken('read-all')).toBe(false);
});

test('the reporter keeps only planned gates, one finite value each', async () => {
	const { acceptResults } = await import('../scripts/gate-results');
	const plan = [
		{ gate_id: 'g1', def_hash: 'h1' },
		{ gate_id: 'g2', def_hash: 'h2' }
	];
	const kept = acceptResults(plan, [
		{ gate_id: 'g1', def_hash: 'h1', value: 1, ms: 5, log: '', sandboxed: true },
		{ gate_id: 'g1', def_hash: 'h1', value: 0, ms: 5, log: '', sandboxed: true },
		{ gate_id: 'g2', def_hash: 'stale', value: 1, ms: 5, log: '', sandboxed: true },
		{ gate_id: 'g3', def_hash: 'h3', value: 1, ms: 5, log: '', sandboxed: true },
		{ gate_id: 'g2', def_hash: 'h2', value: Number.NaN, ms: 5, log: '', sandboxed: true }
	]);
	expect(kept.map((r) => [r.gate_id, r.value])).toEqual([['g1', 1]]);
});
