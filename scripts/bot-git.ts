// git as the App's bot (I-22, I-56): the revert and promote jobs commit under its name.
const BOT = [
	'-c',
	'user.name=avenmaia-agent[bot]',
	'-c',
	'user.email=avenmaia-agent[bot]@users.noreply.github.com'
];

export function git(dir: string, ...args: string[]) {
	const p = Bun.spawnSync(['git', ...BOT, ...args], { cwd: dir });
	return { ok: p.exitCode === 0, out: p.stdout.toString().trim(), err: p.stderr.toString().trim() };
}
