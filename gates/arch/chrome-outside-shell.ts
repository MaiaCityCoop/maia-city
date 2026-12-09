// I-196: page chrome lives in the one app shell (src/lib/shell). Samuel, 2026-12-09: the top bar is
// the logo and the route's title, nothing else, standardized across every route; one left and one
// right aside for sub-nav, tabs and metadata, the same in style and logic; one bottom bar for back,
// the aside buttons and the nav pill. Counts, in src, outside src/lib/shell:
//   - an <aside> (hand the view's side content to the shell: useShell({ left, right }));
//   - an <h1> (the top bar's title is the page's only one; signed-out pages keep their own:
//     the landing, the legal pages, login and consent);
//   - a page header: an eyebrow followed by an <h1>/<h2> title ('MAIA CITY · LAW / Skills');
//   - a NavPill or BottomBar drawn anywhere but the page and the shell, and a BackButton;
//   - the environment's name shown anywhere but the account menu (no badge in the top bar).
// Must be 0. Every violation is printed with its file, line and the fix.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const walk = (dir: string): string[] => {
	try {
		return readdirSync(dir).flatMap((f) => {
			if (f === 'node_modules' || f.startsWith('.')) return [];
			const p = join(dir, f);
			return statSync(p).isDirectory() ? walk(p) : [p];
		});
	} catch {
		return []; // a folder this checkout does not have renders nothing
	}
};

const SHELL = 'src/lib/shell/';
const PAGE = 'src/routes/+page.svelte';
/** Signed-out pages draw their own page (I-196 leaves them out on purpose). */
const OWN_PAGE = [
	'src/lib/Landing.svelte',
	'src/lib/Legal.svelte',
	'src/routes/login/',
	'src/routes/consent/'
];
const ACCOUNT_MENU = 'src/lib/NavPill.svelte';

let count = 0;
const flag = (f: string, line: number, what: string) => {
	count++;
	console.error(`${f}:${line} ${what} (I-196).`);
};
for (const file of walk('src')) {
	const f = file.replaceAll('\\', '/');
	if (!f.endsWith('.svelte') || f.startsWith(SHELL)) continue;
	const lines = readFileSync(file, 'utf8').split('\n');
	const ownPage = OWN_PAGE.some((p) => f.startsWith(p));
	lines.forEach((text, i) => {
		const at = i + 1;
		if (/<aside\b/.test(text))
			flag(f, at, 'an <aside>: hand it to the shell with useShell({ left, right })');
		if (/<h1\b/.test(text) && !ownPage)
			flag(f, at, "an <h1>: the top bar's title is the page's title (apps.ts or useShell title)");
		if (/class="[^"]*\beyebrow\b[^"]*"/.test(text) && !/<h[3-6]\b/.test(text)) {
			const next = lines.slice(i + 1).find((l) => l.trim());
			if (next && /^\s*<h[12]\b/.test(next))
				flag(f, at, 'a page header (eyebrow and title): the top bar says where you are');
		}
		if (/<(NavPill|BottomBar)\b/.test(text) && f !== PAGE)
			flag(f, at, 'the nav pill or bottom bar drawn outside the page: the shell draws it');
		if (/\bBackButton\b/.test(text))
			flag(f, at, 'a back button of its own: hand it to the shell with useShell({ back })');
		if (/\{ENV_NAME\}|data-env=/.test(text) && f !== ACCOUNT_MENU)
			flag(f, at, "the environment's name: it is shown in the account menu only");
	});
}
console.log(count);
