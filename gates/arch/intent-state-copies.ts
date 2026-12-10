// The intent lifecycle is declared once (I-258, I-265): its states, its named sets (unlanded,
// delivered, holdable), its transitions and their effects live in the intent actor (api/actors/)
// or api/intent-lifecycle.ts, and every move goes through one compare-and-set transition.
// Counts, in api, scripts and src outside those homes:
// - SQL that writes an intent's state (UPDATE intent SET ... state =);
// - TypeScript lists of two or more intent states;
// - SQL predicates on an intent state literal (state = 'merged', state IN ('idea', ...)).
// Brain files are left out (memories have states of their own). Prints the sum. Target 0.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const S = "'(?:idea|defined|working|merged|proposal|shipping|live|archived)'";
const HOME = /^api\/(actors\/|intent-lifecycle\.ts$)/;
const files = execFileSync('git', ['ls-files', 'api', 'scripts', 'src'], { encoding: 'utf8' })
	.split('\n')
	.filter(
		(f) => /\.(ts|svelte)$/.test(f) && !HOME.test(f) && !/brain/.test(f) && !f.endsWith('.test.ts')
	);
const writes = /UPDATE\s+intent\s+SET[^;`]*?\bstate\s*=/gi;
const lists = new RegExp(`\\[\\s*${S}\\s*,\\s*${S}`, 'g');
const preds = new RegExp(
	`\\bstate\\s*(?:=|<>|!=|(?:NOT\\s+)?IN\\s*\\(|=\\s*ANY\\s*\\()\\s*${S}`,
	'gi'
);
let total = 0;
for (const f of files) {
	let t = '';
	try {
		t = readFileSync(f, 'utf8');
	} catch {
		continue; // listed but not in this checkout
	}
	const n =
		(t.match(writes) ?? []).length + (t.match(lists) ?? []).length + (t.match(preds) ?? []).length;
	if (n) console.error(`${f}: ${n} copies of the intent lifecycle: use the one declaration`);
	total += n;
}
console.log(total);
