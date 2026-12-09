// I-178 (rule 20 of I-175): no credential is written into the repository. Every file git tracks
// (outside node_modules, lockfiles and binary assets) is read line by line with the same shapes the
// shared brain refuses to store (api/brain/secrets.ts, I-99): private keys, cloud and GitHub keys,
// sk- and npg_ keys, Slack tokens, JWTs, passwords in URLs and named assignments of long values.
// Test files (*.test.ts) are left out: they hold made-up keys on purpose, to prove the refusal.
// Must be 0: read the value from the environment through api/config.ts, or a CI secret.
import { readFileSync } from 'node:fs';
import { holdsSecret } from '../../api/brain/secrets';

const SKIP =
	/(^|\/)node_modules\/|\.lock$|-lock\.|\.(png|jpe?g|gif|webp|ico|woff2?|ttf|otf|pdf|mp[34]|wasm)$|\.test\.ts$/;

const tracked = Bun.spawnSync(['git', 'ls-files'])
	.stdout.toString()
	.split('\n')
	.filter((f) => f && !SKIP.test(f));
let count = 0;
for (const f of tracked) {
	let text: string;
	try {
		text = readFileSync(f, 'utf8');
	} catch {
		continue; // listed but not in this checkout (a sparse or partial tree)
	}
	text.split('\n').forEach((line, i) => {
		if (!holdsSecret(line)) return;
		count++;
		console.error(
			`${f}:${i + 1} looks like a credential: remove it, rotate it, and read it from the environment through api/config.ts (rule 20, I-175).`
		);
	});
}
console.log(count);
