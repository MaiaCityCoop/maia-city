// I-239: a gate's verdict is derived data of its definition (def_hash) and of exactly what its run
// read: its input closure. The push job runs each gate under strace and reports what the run opened
// inside the workspace (a manifest); the judge hashes it against git trees (api/gates/inputs.ts).
// A closure that cannot be known exactly (the run changed directory, used io_uring, read git's own
// files, or strace printed a line or path it cannot read) is null: nothing is reported, and that
// gate is measured every time.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, normalize, relative, sep } from 'node:path';
import type { Entry } from '../api/gates/inputs';

/** The syscalls that read or probe a path, and the ones that make a closure unknowable. */
export const TRACED = [
	'open',
	'openat',
	'openat2',
	'creat',
	'stat',
	'lstat',
	'newfstatat',
	'statx',
	'access',
	'faccessat',
	'faccessat2',
	'readlink',
	'readlinkat',
	'chdir',
	'fchdir',
	'io_uring_setup'
];

/**
 * The command that runs `cmd` traced into files `<prefix>.<pid>`, one per process (I-239). When the
 * runner's limit kills strace, its tracees die with it instead of running on detached.
 */
export function tracedCommand(cmd: string[], prefix: string) {
	const only = `trace=${TRACED.join(',')}`;
	return ['strace', '--kill-on-exit', '-f', '-ff', '-qq', '-y', '-o', prefix, '-e', only, ...cmd];
}

/** Paths the workspace itself does not decide, or that other inputs already cover. */
function skipped(rel: string, spec: string) {
	return rel === spec || rel === 'node_modules' || rel.startsWith(`node_modules${sep}`);
}

const LINE =
	/^(\w+)\((?:(AT_FDCWD|-?\d+)(?:<([^>]*)>)?, )?"((?:[^"\\]|\\.)*)"(.*)\) += (-?\d+)(?:<([^>]*)>)?(?: (E[A-Z]+))?/;

/**
 * The manifest of one run from its strace lines, or null when it cannot be known exactly. `ws` is the
 * workspace (absolute), `spec` the gate's own path (its bytes are the def_hash's).
 */
export function parseTrace(lines: string[], ws: string, spec: string): Entry[] | null {
	const root = normalize(ws);
	const entries = new Map<string, Entry>();
	const add = (abs: string, kind: 'f' | 'd' | 'p') => {
		const rel = relative(root, normalize(abs));
		if (rel.startsWith('..') || rel.startsWith(sep) || /^[a-z]+:/i.test(rel)) return true;
		if (rel === '.git' || rel.startsWith(`.git${sep}`)) return false;
		const path = rel === '' ? '.' : rel.split(sep).join('/');
		if (skipped(path, spec)) return true;
		const was = entries.get(path)?.[0];
		// The strongest use wins: read over listed over probed.
		if (!was || 'pdf'.indexOf(kind) > 'pdf'.indexOf(was)) entries.set(path, `${kind}:${path}`);
		return true;
	};
	for (const raw of lines) {
		const line = raw.trim();
		if (!line || line.startsWith('+++') || line.startsWith('---')) continue;
		const call = /^(\w+)\(/.exec(line)?.[1];
		if (!call) return null;
		if (call === 'chdir' || call === 'fchdir' || call === 'io_uring_setup') return null;
		if (call === 'execve' || call === 'exit' || call === 'exit_group') continue;
		const m = LINE.exec(line);
		// An unreadable line could hide a read: the closure is unknown.
		if (!m) return null;
		const [, , , dirPath, path, rest, ret, resolved, errno] = m;
		if (path!.includes('\\')) return null;
		// A path with no directory fd (access, stat) or AT_FDCWD is the cwd's: the workspace, since
		// a run that changes directory is refused above.
		const fd = m[2];
		const base = path!.startsWith('/')
			? ''
			: fd === undefined || fd === 'AT_FDCWD'
				? (dirPath ?? root)
				: (dirPath ?? null);
		if (base === null) return null;
		const asked = base ? join(base, path!) : path!;
		const opened = /^(open|openat|openat2|creat)$/.test(call);
		const failed = Number(ret) < 0;
		let ok: boolean;
		if (opened && !failed) {
			const target = resolved ?? asked;
			ok = add(target, /O_DIRECTORY/.test(rest!) ? 'd' : 'f');
			// A path reached through a link depends on the link too.
			if (resolved && normalize(resolved) !== normalize(asked)) ok = ok && add(asked, 'p');
		} else {
			if (failed && !errno) return null;
			ok = add(asked, 'p');
		}
		if (!ok) return null;
	}
	return [...entries.values()].sort();
}

/** The manifest of a traced run, from its per-process files, or null. */
export function readTrace(prefix: string, ws: string, spec: string): Entry[] | null {
	const dir = prefix.slice(0, prefix.lastIndexOf('/')) || '.';
	const name = prefix.slice(prefix.lastIndexOf('/') + 1);
	const files = existsSync(dir) ? readdirSync(dir).filter((f) => f.startsWith(`${name}.`)) : [];
	if (!files.length) return null;
	const all: Entry[] = [];
	for (const f of files) {
		const m = parseTrace(readFileSync(join(dir, f), 'utf8').split('\n'), ws, spec);
		if (!m) return null;
		all.push(...m);
	}
	return mergeEntries(all);
}

/** Entries of several processes as one manifest, the strongest use of each path kept. */
export function mergeEntries(entries: Entry[]): Entry[] {
	const by = new Map<string, Entry>();
	for (const e of entries) {
		const path = e.slice(2);
		const was = by.get(path)?.[0];
		if (!was || 'pdf'.indexOf(e[0]!) > 'pdf'.indexOf(was)) by.set(path, e);
	}
	return [...by.values()].sort();
}
