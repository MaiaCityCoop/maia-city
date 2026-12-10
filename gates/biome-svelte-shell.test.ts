// G (I-361) Biome formats the shell, +layout and the Svelte files no view slice owns: slice 5 of
// I-315. Biome includes these 16 files, lints and formats them (`biome ci` passes on them), and
// Prettier no longer checks them (.prettierignore names each one).
import { expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { getFileInfo } from 'prettier';

const FILES = [
	'src/lib/ArtifactAuthors.svelte',
	'src/lib/Async.svelte',
	'src/lib/BlobImage.svelte',
	'src/lib/Icon.svelte',
	'src/lib/Logo.svelte',
	'src/lib/MailLane.svelte',
	'src/lib/Waitlist.svelte',
	'src/lib/shell/AsideMeta.svelte',
	'src/lib/shell/AsideNav.svelte',
	'src/lib/shell/AsideSection.svelte',
	'src/lib/shell/BottomBar.svelte',
	'src/lib/shell/Shell.svelte',
	'src/routes/+layout.svelte',
	'src/routes/privacy-policy/+page.svelte',
	'src/routes/profile/+page.svelte',
	'src/routes/site-notice/+page.svelte'
];

test('the slice names files that exist', () => {
	expect(FILES.filter((f) => !existsSync(f))).toEqual([]);
});

test('Biome includes, lints and formats all of them', () => {
	const bin = 'node_modules/.bin/biome';
	expect(existsSync(bin), 'Biome is not installed').toBe(true);
	const r = spawnSync(bin, ['ci', '--colors=off', ...FILES], { encoding: 'utf8' });
	const out = `${r.stdout}\n${r.stderr}`;
	expect(r.status, out.slice(-4000)).toBe(0);
	expect(out).toContain(`Checked ${FILES.length} files`);
});

test('Prettier no longer checks them', async () => {
	const still: string[] = [];
	for (const f of FILES) {
		const info = await getFileInfo(f, { ignorePath: '.prettierignore' });
		if (!info.ignored) still.push(f);
	}
	expect(still).toEqual([]);
});
