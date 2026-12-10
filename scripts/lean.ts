// I-209: the Ladder's proof runner. Lean 4 checks the proofs in lean/ (the gate pass rule of
// api/gates/rule.ts: the ratchet only tightens). The toolchain is one pinned release, fetched once
// into a cache (CI keeps the cache keyed on the version) and checked against its SHA-256, the way
// scripts/tlc.ts keeps TLC. A gate with runner 'proof' runs `lake build` in its spec.path; the gate
// runner fetches the toolchain before measuring, and only when the plan holds a proof gate.
//
//   bun scripts/lean.ts           builds lean/, then the differential test against the TypeScript
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { improves, isLooser, judgeValue, limitFor, parseRule } from '../api/gates';

/** A released Lean, never a nightly: lean/lean-toolchain names the same version. */
export const LEAN = {
	version: '4.19.0',
	url: 'https://github.com/leanprover/lean4/releases/download/v4.19.0/lean-4.19.0-linux.zip',
	sha256: '4e09ca16ff782f51f58b409e7bf983591a3fa17b85aa18d56feddca4398b7f29'
};

/** What `lake build` printed for a proof that does not hold yet: it counts as no proof. */
const SORRY = /declaration uses 'sorry'/;

/** A proof gate's value: 1 for a build that succeeded with no sorry, else 0. */
export const proofValue = (code: number, log: string) => (code === 0 && !SORRY.test(log) ? 1 : 0);

/**
 * The command a proof gate runs. spec.path a directory: `lake build` there (its default targets).
 * I-349: spec.path a .lean file, the hash-locked source: the module it is, built in the nearest
 * package above it, so the locked theorems are checked even if nothing imports them. Null for a
 * file in no package inside the workspace.
 */
export function proofCommand(ws: string, path: string): string[] | null {
	if (!path.endsWith('.lean')) return ['lake', '--dir', path, 'build'];
	const parts = path.split('/');
	for (let i = parts.length - 1; i > 0; i--) {
		const dir = parts.slice(0, i).join('/');
		if (['lakefile.toml', 'lakefile.lean'].some((f) => existsSync(join(ws, dir, f))))
			return [
				'lake',
				'--dir',
				dir,
				'build',
				parts
					.slice(i)
					.join('.')
					.replace(/\.lean$/, '')
			];
	}
	return null;
}

const sha = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');

/** The pinned toolchain's bin directory from the cache, fetched and verified when missing. */
export async function toolchain(dir = process.env.LEAN_CACHE ?? join(homedir(), '.cache', 'lean')) {
	const bin = join(dir, `lean-${LEAN.version}-linux`, 'bin');
	if (existsSync(join(bin, 'lake'))) return bin;
	const res = await fetch(LEAN.url);
	if (!res.ok) throw new Error(`Lean ${LEAN.version}: ${res.status} from ${LEAN.url}`);
	const bytes = new Uint8Array(await res.arrayBuffer());
	if (sha(bytes) !== LEAN.sha256) throw new Error(`Lean ${LEAN.version}: SHA-256 does not match`);
	mkdirSync(dir, { recursive: true });
	const zip = join(dir, `lean-${LEAN.version}.zip`);
	writeFileSync(zip, bytes);
	try {
		const u = Bun.spawnSync(['unzip', '-q', '-o', zip, '-d', dir]);
		if (u.exitCode !== 0) throw new Error(`Lean ${LEAN.version}: unzip failed: ${u.stderr}`);
	} finally {
		rmSync(zip, { force: true });
	}
	return bin;
}

/** Puts the toolchain on PATH when any of these gates is a proof; gates run with this PATH. */
export async function forProofs(gates: { runner: string }[]) {
	if (!gates.some((g) => g.runner === 'proof')) return;
	process.env.PATH = `${await toolchain()}:${process.env.PATH ?? ''}`;
}

export const OPS = ['<=', '<', '>=', '>', '=='] as const;

/** The TypeScript's answer to one differential case, in the Lean executable's format. */
export function tsAnswer(line: string) {
	const [no, nt, po, pt, v, b] = line.split(' ');
	const next = `${no} ${nt}`;
	const bit = (x: boolean) => (x ? '1' : '0');
	return [
		bit(isLooser(next, `${po} ${pt}`)),
		String(limitFor(parseRule(next), Number(b))),
		bit(judgeValue(next, Number(v), null).pass),
		bit(judgeValue(next, Number(v), Number(b)).pass),
		bit(improves(next, Number(v), Number(b)))
	].join(' ');
}

/** Generated cases over small integers, so equal targets and boundaries come up often. */
export function cases(n: number, seed = 1) {
	let s = seed >>> 0;
	const rand = (k: number) => {
		s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
		return s % k;
	};
	const int = () => rand(13) - 6;
	return Array.from(
		{ length: n },
		() => `${OPS[rand(5)]} ${int()} ${OPS[rand(5)]} ${int()} ${int()} ${int()}`
	);
}

if (import.meta.main) {
	const root = resolve(import.meta.dir, '..', 'lean');
	const env = { ...process.env, PATH: `${await toolchain()}:${process.env.PATH ?? ''}` };
	const lake = (...args: string[]) => {
		const p = Bun.spawnSync(['lake', ...args], { cwd: root, env, stdout: 'pipe', stderr: 'pipe' });
		return { code: p.exitCode, log: `${p.stdout}${p.stderr}` };
	};
	const built = lake('build');
	if (proofValue(built.code, built.log) !== 1) {
		console.log(built.log);
		console.log('::error::lean/: the proofs do not build, or one uses sorry');
		process.exit(1);
	}
	console.log('ok   lean/: every proof builds, none uses sorry');
	const exe = lake('build', 'ladder-diff');
	if (exe.code !== 0) {
		console.log(exe.log);
		console.log('::error::lean/: the differential executable does not build');
		process.exit(1);
	}
	const input = cases(20_000);
	const p = Bun.spawnSync([join(root, '.lake', 'build', 'bin', 'ladder-diff')], {
		stdin: new TextEncoder().encode(input.join('\n') + '\n'),
		stdout: 'pipe'
	});
	const lean = p.stdout.toString().trim().split('\n');
	const differ = input.filter((c, i) => tsAnswer(c) !== lean[i]);
	for (const c of differ.slice(0, 10))
		console.log(`::error::differs on "${c}": TS ${tsAnswer(c)}, Lean ${lean[input.indexOf(c)]}`);
	if (lean.length !== input.length || differ.length) process.exit(1);
	console.log(`ok   ${input.length} generated cases: the TypeScript equals the Lean model`);
}
