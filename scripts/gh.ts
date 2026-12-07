// git and gh for the jobs that act with the GitHub App's token (I-22 revert, I-56 promote).
// No package imports: these jobs never run `bun install`.

export function tools(dir: string) {
	const sh = (cmd: string[]) => {
		const p = Bun.spawnSync(cmd, { cwd: dir });
		return { code: p.exitCode, out: p.stdout.toString().trim(), err: p.stderr.toString().trim() };
	};
	const must = (cmd: string[]) => {
		const r = sh(cmd);
		if (r.code !== 0) throw new Error(`${cmd.slice(0, 3).join(' ')}: ${r.err}`);
		return r.out;
	};
	return {
		must,
		// ls-remote exits 2 when no such branch exists.
		branchExists: async (b: string) =>
			sh(['git', 'ls-remote', '--exit-code', '--heads', 'origin', b]).code === 0,
		/** Opens a PR and returns its number. */
		openPr: async (o: { head: string; base: string; title: string; body: string }) => {
			const url = must([
				'gh',
				'pr',
				'create',
				'--base',
				o.base,
				'--head',
				o.head,
				'--title',
				o.title,
				'--body',
				o.body
			]);
			const n = /\/pull\/(\d+)/.exec(url)?.[1];
			if (!n) throw new Error(`no PR number in "${url}"`);
			return Number(n);
		}
	};
}
