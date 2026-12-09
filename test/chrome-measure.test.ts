// I-196: the chrome measure (gates/arch/chrome-outside-shell.ts) sees what it claims to see. It runs on
// a throwaway tree holding each shape it counts (it must find every one, with file and line) and the
// forms that are fine (inside the shell, signed-out pages, content headings), then on this repository.
import { expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

const ROOT = resolve(import.meta.dir, '..');
const run = (cwd: string) => {
	const r = Bun.spawnSync(['bun', join(ROOT, 'gates/arch/chrome-outside-shell.ts')], { cwd });
	return { count: Number(r.stdout.toString().trim()), log: r.stderr.toString() };
};
const on = (files: Record<string, string>) => {
	const dir = mkdtempSync(join(tmpdir(), 'i196-'));
	try {
		for (const [path, text] of Object.entries(files)) {
			mkdirSync(dirname(join(dir, path)), { recursive: true });
			writeFileSync(join(dir, path), text);
		}
		return run(dir);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
};

test('every shape of chrome outside the shell is found, with its file and line', () => {
	const r = on({
		'src/lib/Bad.svelte': [
			'<script>import BackButton from "./BackButton.svelte";</script>',
			'<p class="eyebrow">Maia City · Law</p>',
			'<h2>Skills</h2>',
			'<aside>facts</aside>',
			'<h1>Title</h1>',
			'<NavPill {me} />',
			'<span class="env">{ENV_NAME}</span>'
		].join('\n')
	});
	expect(r.count).toBe(6);
	for (const at of [
		'Bad.svelte:1 ',
		'Bad.svelte:2 ',
		'Bad.svelte:4 ',
		'Bad.svelte:5 ',
		'Bad.svelte:6 '
	])
		expect(r.log).toContain(at);
	expect(r.log).toContain('Bad.svelte:7 ');
});

test('the shell, signed-out pages, the account menu and content headings are fine', () => {
	const r = on({
		'src/lib/shell/Shell.svelte':
			'<header class="top"><h1>{title}</h1></header>\n<aside>{left}</aside>',
		'src/lib/shell/BottomBar.svelte': '<BottomBar />',
		'src/lib/Landing.svelte': '<h1>We build the world</h1>',
		'src/lib/Legal.svelte': '<h1>{title}</h1>',
		'src/routes/login/+page.svelte': '<h1>Sign in</h1>',
		'src/routes/+page.svelte': '<Shell><NavPill {me} /></Shell>\n<BottomBar {center} />',
		'src/lib/NavPill.svelte': '<p>{me.role} · {ENV_NAME}</p>',
		'src/lib/Card.svelte': [
			'<span class="eyebrow">Work</span>',
			'<h3 class="eyebrow">Goal</h3>',
			'<p class="eyebrow">Group</p>',
			'<p>text</p>',
			'<h2>Level 1</h2>'
		].join('\n')
	});
	expect(r.log).toBe('');
	expect(r.count).toBe(0);
});

test('this repository has no chrome outside the shell', () => {
	expect(run(ROOT).count).toBe(0);
});
