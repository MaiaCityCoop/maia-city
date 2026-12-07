// I-68: CI passed on main. Tells live's judge, which records the commit's tree (asked of GitHub)
// and posts 'maia ci' on it, so promotions into next and live do not run CI again. Sends no input:
// the token names the commit. An older live without the op only warns.
import { call, oidcToken } from './live-call';
import { tolerant } from './state-sync';

const r = await tolerant('ci.passed', async () =>
	call<{ commit: string; tree: string }>(await oidcToken(), 'ci.passed', {})
);
if (r)
	console.log(
		`The judge recorded CI's pass on ${r.commit.slice(0, 7)} (tree ${r.tree.slice(0, 7)})`
	);
