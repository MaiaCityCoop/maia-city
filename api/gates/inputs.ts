// I-239: a gate's verdict is derived data of its definition (def_hash) and of exactly what its run
// read: its input closure. A push run on main's runner traces each gate and reports what it opened
// in the workspace (a manifest, scripts/gate-inputs.ts). The judge hashes that manifest against the
// commit's git tree, asked of GitHub, never of the run: equal hashes on another commit mean the run
// there would read the same bytes, so its verdict is reused.
import { blake3 } from '@noble/hashes/blake3.js';
import { bytesToHex } from '@noble/hashes/utils.js';

/**
 * One thing a run depended on, by workspace path:
 *   f:<path>  a file it opened: its bytes
 *   d:<path>  a directory it opened: its entry names
 *   p:<path>  a path it only probed (stat, access, a failed open): absent, file, dir or link
 */
export type Entry = `${'f' | 'd' | 'p'}:${string}`;
/** One entry of a git tree, as GitHub's recursive tree lists it. */
export type TreeEntry = {
	path: string;
	type: 'blob' | 'tree' | 'commit';
	mode: string;
	sha: string;
};

/** Bump when what an entry means or how it is hashed changes: older hashes stop matching. */
export const INPUTS_VERSION = 'inputs-v1';

/** What one path is in a tree. */
type Node = { kind: 'file' | 'link' | 'dir' | 'module'; sha: string };

/** A git tree as a lookup: each path's node and each directory's entry names. */
export function indexTree(tree: TreeEntry[]) {
	const nodes = new Map<string, Node>([['.', { kind: 'dir', sha: '' }]]);
	const children = new Map<string, string[]>([['.', []]]);
	for (const e of tree) {
		const kind =
			e.type === 'tree'
				? 'dir'
				: e.type === 'commit'
					? 'module'
					: e.mode === '120000'
						? 'link'
						: 'file';
		nodes.set(e.path, { kind, sha: e.sha });
		const cut = e.path.lastIndexOf('/');
		const parent = cut < 0 ? '.' : e.path.slice(0, cut);
		children.set(parent, [...(children.get(parent) ?? []), e.path.slice(cut + 1)]);
		if (kind === 'dir' && !children.has(e.path)) children.set(e.path, []);
	}
	return { nodes, children };
}
export type TreeIndex = ReturnType<typeof indexTree>;

const hex = (s: string) => bytesToHex(blake3(new TextEncoder().encode(s)));

/** The parent directories of a path, innermost last. */
function parents(path: string) {
	const parts = path.split('/');
	return parts.slice(0, -1).map((_, i) => parts.slice(0, i + 1).join('/'));
}

/**
 * The input hash of a manifest in a commit's tree, or null when the tree cannot say what the run
 * read: a file it opened that git does not track (generated or written by the run), or a path
 * through a symlinked directory. A probed path git lacks is simply absent, as in the run.
 */
export function inputHash(entries: readonly string[], tree: TreeIndex): string | null {
	const lines = [INPUTS_VERSION, `lock ${tree.nodes.get('bun.lock')?.sha ?? 'none'}`];
	for (const e of [...new Set(entries)].sort()) {
		const kind = e[0];
		const path = e.slice(2);
		if (e[1] !== ':' || !'fdp'.includes(kind ?? '') || !path || path.startsWith('/')) return null;
		if (path.split('/').some((p) => p === '..' || p === '' || (p === '.' && path !== '.')))
			return null;
		if (parents(path).some((p) => tree.nodes.get(p)?.kind === 'link')) return null;
		const node = tree.nodes.get(path);
		let state: string;
		if (kind === 'p') state = node?.kind ?? 'absent';
		else if (kind === 'd') {
			if (node && node.kind !== 'dir')
				state = node.kind === 'link' ? `link ${node.sha}` : node.kind;
			else if (!node) return null;
			else state = `dir ${hex([...(tree.children.get(path) ?? [])].sort().join('\n'))}`;
		} else {
			if (!node || node.kind === 'module') return null;
			state = node.kind === 'dir' ? 'dir' : `${node.kind} ${node.sha}`;
		}
		lines.push(`${e} ${state}`);
	}
	return hex(lines.join('\n'));
}
