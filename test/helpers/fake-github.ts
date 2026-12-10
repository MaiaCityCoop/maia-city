// I-321: a small GitHub in memory for the gates of live's revert (api/forge-revert.ts): commits
// with whole-file trees, branch refs, the merges endpoint (a three-way merge per file, 409 on a
// conflict) and PRs. Answers forge-pr's PrCall as GitHub's REST API does, and fails the way
// forge-http does (`github <path>: <status>`).
import type { PrCall } from '../../api/forge-pr';

type Files = Record<string, string>;
type Commit = { message: string; tree: string; parents: string[] };

export function fakeGithub(repo = 'o/r') {
	const trees = new Map<string, Files>();
	const commits = new Map<string, Commit>();
	const refs = new Map<string, string>();
	const pulls: { number: number; head: string; base: string; title: string; body: string }[] = [];
	let n = 0;
	const id = () => (++n).toString(16).padStart(40, '0');
	const fail = (path: string, status: number): never => {
		throw new Error(`github ${path}: ${status}`);
	};
	const treeOf = (files: Files) => {
		const t = id();
		trees.set(t, { ...files });
		return t;
	};
	const commit = (message: string, files: Files, parents: string[]) => {
		const sha = id();
		commits.set(sha, { message, tree: treeOf(files), parents });
		return sha;
	};
	const ancestors = (sha: string) => {
		const seen = new Set<string>();
		const walk = [sha];
		while (walk.length) {
			const s = walk.pop()!;
			if (seen.has(s)) continue;
			seen.add(s);
			walk.push(...commits.get(s)!.parents);
		}
		return seen;
	};
	/** The nearest common ancestor along first parents of a, then any parent. */
	const mergeBase = (a: string, b: string) => {
		const ofB = ancestors(b);
		const walk = [a];
		while (walk.length) {
			const s = walk.shift()!;
			if (ofB.has(s)) return s;
			walk.push(...commits.get(s)!.parents);
		}
		return null;
	};
	const files = (sha: string) => trees.get(commits.get(sha)!.tree)!;

	const at = `/repos/${repo}`;
	const call: PrCall = async (method, path, body) => {
		const b = (body ?? {}) as Record<string, unknown>;
		const route = `${method} ${path.replace(at, '')}`;
		let m: RegExpExecArray | null;
		if ((m = /^GET \/git\/commits\/(\w+)$/.exec(route))) {
			const c = commits.get(m[1]!) ?? fail(path, 404);
			return {
				sha: m[1],
				message: c.message,
				tree: { sha: c.tree },
				parents: c.parents.map((sha) => ({ sha }))
			};
		}
		if (route === 'POST /git/commits') {
			const sha = id();
			const tree = b.tree as string;
			if (!trees.has(tree)) fail(path, 422);
			commits.set(sha, { message: b.message as string, tree, parents: b.parents as string[] });
			return { sha };
		}
		if ((m = /^GET \/git\/matching-refs\/(.+)$/.exec(route))) {
			const prefix = `refs/${m[1]}`;
			return [...refs.keys()].filter((r) => r.startsWith(prefix)).map((ref) => ({ ref }));
		}
		if ((m = /^GET \/git\/ref\/(.+)$/.exec(route)))
			return { object: { sha: refs.get(`refs/${m[1]}`) ?? fail(path, 404) } };
		if (route === 'POST /git/refs') {
			if (refs.has(b.ref as string)) fail(path, 422);
			refs.set(b.ref as string, b.sha as string);
			return { ref: b.ref };
		}
		if ((m = /^PATCH \/git\/refs\/(.+)$/.exec(route))) {
			if (!refs.has(`refs/${m[1]}`)) fail(path, 422);
			refs.set(`refs/${m[1]}`, b.sha as string);
			return {};
		}
		if ((m = /^DELETE \/git\/refs\/(.+)$/.exec(route))) {
			if (!refs.delete(`refs/${m[1]}`)) fail(path, 422);
			return null;
		}
		if ((m = /^GET \/commits\?sha=(\w+)/.exec(route))) {
			const out: { sha: string; commit: { message: string } }[] = [];
			for (let s: string | undefined = m[1]; s && out.length < 100; s = commits.get(s)!.parents[0])
				out.push({ sha: s, commit: { message: commits.get(s)!.message } });
			return out;
		}
		if (route === 'POST /merges') {
			const ref = `refs/heads/${b.base as string}`;
			const ours = refs.get(ref) ?? fail(path, 404);
			const theirs = b.head as string;
			const base = mergeBase(ours, theirs);
			const [o, t, a] = [files(ours), files(theirs), base ? files(base) : {}];
			const merged: Files = {};
			for (const p of new Set([...Object.keys(o), ...Object.keys(t), ...Object.keys(a)])) {
				const v =
					o[p] === a[p] ? t[p] : t[p] === a[p] ? o[p] : o[p] === t[p] ? o[p] : fail(path, 409);
				if (v !== undefined) merged[p] = v;
			}
			const sha = commit(`Merge ${theirs} into ${b.base as string}`, merged, [ours, theirs]);
			refs.set(ref, sha);
			return { sha, commit: { tree: { sha: commits.get(sha)!.tree } } };
		}
		if ((m = /^GET \/pulls\?head=[^:]+:([^&]+)&state=open$/.exec(route))) {
			const head = decodeURIComponent(m[1]!);
			return pulls
				.filter((p) => p.head === head)
				.map((p) => ({ number: p.number, draft: false, node_id: `PR_${p.number}` }));
		}
		if (route === 'POST /pulls') {
			const pr = {
				number: 400 + pulls.length + 1,
				head: b.head as string,
				base: b.base as string,
				title: b.title as string,
				body: b.body as string
			};
			pulls.push(pr);
			return { number: pr.number };
		}
		if ((m = /^PATCH \/pulls\/(\d+)$/.exec(route))) return {};
		throw new Error(`fake github: no route for ${route}`);
	};

	return {
		repo,
		call,
		commit,
		files,
		refs,
		pulls,
		commits,
		/** Moves a branch to a commit (a push). */
		push: (branch: string, sha: string) => void refs.set(`refs/heads/${branch}`, sha)
	};
}

/** Main as a red run finds it: a base, then the guilty PR's commit, then a later commit. */
export function redMain(subject = 'Breaks main (I-7) (#453)') {
	const gh = fakeGithub();
	const base = gh.commit('Base', { 'a.txt': 'one\n', 'b.txt': 'b\n' }, []);
	const guilty = gh.commit(subject, { 'a.txt': 'two\n', 'b.txt': 'b\n' }, [base]);
	const later = gh.commit('Later (#454)', { 'a.txt': 'two\n', 'b.txt': 'b2\n' }, [guilty]);
	gh.push('main', later);
	return { gh, base, guilty, later };
}
