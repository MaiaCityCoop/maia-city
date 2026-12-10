// I-178 (rule 20 of I-175): no credential is written into the repository. Every file git tracks
// (outside node_modules, lockfiles and binary assets) is read line by line with the same shapes the
// shared brain refuses to store (api/brain/secrets.ts, I-99): private keys, cloud, GitHub, Polar,
// Neon and webhook keys, sk- and npg_ keys, Slack tokens, JWTs, Postmark tokens, passwords in URLs
// and named assignments of long values.
// Test files (*.test.ts) are read too (I-426): with the key shapes only, since they name made-up
// values on purpose; a made-up key is built at run time ('AKIA' + 'A'.repeat(16)), never written
// whole. Must be 0: read the value from the environment through api/config.ts, or a CI secret.
import { holdsKey, holdsSecret } from '../../api/brain/secrets';
import { report, text, tracked } from './lib';

const SKIP =
	/(^|\/)node_modules\/|\.lock$|-lock\.|\.(png|jpe?g|gif|webp|ico|woff2?|ttf|otf|pdf|mp[34]|wasm)$/;

const found: string[] = [];
for (const f of tracked().filter((f) => !SKIP.test(f))) {
	const looks = f.endsWith('.test.ts') ? holdsKey : holdsSecret;
	text(f)
		.split('\n')
		.forEach((line, i) => {
			if (looks(line))
				found.push(
					`${f}:${i + 1} looks like a credential: remove it, rotate it, and read it from the environment through api/config.ts (rule 20, I-175).`
				);
		});
}
report(found);
