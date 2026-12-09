// I-188: one door to every secret. api/services/registry.ts declares each secret (ours and third
// parties') with the files allowed to use it. Counts, in api and src:
//   - a secret's environment variable named outside api/services (comments and tests excepted; the
//     local entry points api/dev.ts and api/local.ts may set up a local run's variables);
//   - credential(...) or requiredCredential(...) asked for a secret by a file that is not its owner;
//   - readEnv(...) called outside api/config.ts and api/services (the one environment reader).
// Ask the secret's owner for what you need, or register a new secret with its one owner. Must be 0.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { SECRETS } from '../../api/services/registry';

const walk = (dir: string): string[] => {
	try {
		return readdirSync(dir).flatMap((f) => {
			if (f === 'node_modules' || f.startsWith('.')) return [];
			const p = join(dir, f);
			return statSync(p).isDirectory() ? walk(p) : [p];
		});
	} catch {
		return []; // a folder this checkout does not have holds no secret
	}
};

const SECRETS_BY_ENV = new Map(Object.values(SECRETS).map((s) => [s.env, s]));
const ENV_NAME = new RegExp(`\\b(${[...SECRETS_BY_ENV.keys()].join('|')})\\b`);
const ASK = /\b(?:credential|requiredCredential)\(\s*['"](\w+)['"]/g;
const ENTRY = new Set(['api/dev.ts', 'api/local.ts']);
const secrets: Record<string, { owners: readonly string[] }> = SECRETS;

let count = 0;
const flag = (f: string, line: number, what: string) => {
	count++;
	console.error(`${f}:${line} ${what} (I-188).`);
};
for (const f of ['api', 'src'].flatMap(walk)) {
	const path = f.replaceAll('\\', '/');
	if (!/\.(ts|svelte)$/.test(path) || path.endsWith('.test.ts')) continue;
	if (path.startsWith('api/services/')) continue;
	readFileSync(f, 'utf8')
		.split('\n')
		.forEach((line, i) => {
			const t = line.trim();
			if (t.startsWith('//') || t.startsWith('*') || t.startsWith('/*')) return;
			const named = ENV_NAME.exec(t);
			if (named && !ENTRY.has(path))
				flag(path, i + 1, `names the secret ${named[1]}: ask its owner, or credential() there`);
			for (const m of t.matchAll(ASK)) {
				const owners = secrets[m[1]]?.owners;
				if (!owners?.includes(path))
					flag(
						path,
						i + 1,
						`asks for the secret '${m[1]}' but is not its owner (${owners?.join(', ') ?? 'not registered'}): go through the owner`
					);
			}
			if (/\breadEnv\(/.test(t) && path !== 'api/config.ts')
				flag(
					path,
					i + 1,
					'reads the environment directly: use config, or credential() for a secret'
				);
		});
}
console.log(count);
