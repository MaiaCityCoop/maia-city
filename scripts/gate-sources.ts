// I-379: an active gate version must be main's own file. I-342's merge switched on a G-98 version
// that imported a deleted script, and every run measured it for an hour. The gate runner reads
// each planned gate's file from git's objects (placeSource overwrites only the working tree) and
// names the gates whose locked source differs. A gate with no file in the tree (a source kept
// only on live) is not counted.
import { blake3 } from '@noble/hashes/blake3.js';
import { bytesToHex } from '@noble/hashes/utils.js';

type Planned = { name: string; spec: { path: string }; source_hash: string };

/** The names of the planned gates whose locked source is not the file `read` gives for its path. */
export function divergent(gates: Planned[], read: (path: string) => Uint8Array | null): string[] {
	const names: string[] = [];
	for (const g of gates) {
		const bytes = read(g.spec.path);
		if (bytes && bytesToHex(blake3(bytes)) !== g.source_hash) names.push(g.name);
	}
	return names;
}

/** A file as commit `rev` holds it in `dir`'s repository, or null when it has none. */
export function committed(dir: string, rev: string) {
	return (path: string): Uint8Array | null => {
		const p = Bun.spawnSync(['git', 'cat-file', 'blob', `${rev}:${path}`], { cwd: dir });
		return p.exitCode === 0 ? new Uint8Array(p.stdout) : null;
	};
}
