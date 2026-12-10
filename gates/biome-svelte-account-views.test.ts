// G (I-360) Biome formats the account, chat, landing and route views: slice 4 of I-315.
// The 20 views I-329 reworked sit in biome.jsonc's includes and in .prettierignore, MaiaChat keeps
// no prettier-ignore, and `biome ci` passes on every one of them.
import { expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';

const lib = [
	'Auth',
	'AuthCard',
	'EmailLevel',
	'Identities',
	'Members',
	'Membership',
	'Profile',
	'RenameField',
	'Landing',
	'Legal',
	'NavPill',
	'ProgressBar',
	'MaiaChat',
	'ChatImages',
	'ChatSteps',
	'ChatThinking',
	'VoiceInput'
];
const routes = ['', 'consent/', 'login/'];
const files = [
	...lib.map((n) => `src/lib/${n}.svelte`),
	...routes.map((r) => `src/routes/${r}+page.svelte`)
];

const missing = (have: string[]) => files.filter((f) => !have.includes(f));

test('slice 4: the views exist, Biome includes them, Prettier ignores them', () => {
	expect(missing(files.filter((f) => existsSync(f)))).toEqual([]);
	const biome = Bun.JSONC.parse(readFileSync('biome.jsonc', 'utf8')) as {
		files?: { includes?: string[] };
	};
	expect(missing(biome.files?.includes ?? [])).toEqual([]);
	const ignored = readFileSync('.prettierignore', 'utf8')
		.split('\n')
		.map((l) => l.trim());
	expect(missing(ignored)).toEqual([]);
});

test('slice 4: MaiaChat holds no prettier-ignore', () => {
	expect(readFileSync('src/lib/MaiaChat.svelte', 'utf8')).not.toContain('prettier-ignore');
});

test('slice 4: biome ci passes on the views', () => {
	const r = spawnSync('node_modules/.bin/biome', ['ci', '--colors=off', ...files], {
		encoding: 'utf8'
	});
	expect(r.status, `${r.error ?? ''}${r.stdout}\n${r.stderr}`.slice(-4000)).toBe(0);
});
