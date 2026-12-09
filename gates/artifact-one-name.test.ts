// G (I-192) One name: artifact. Samuel, 2026-12-09: "globally rename resources to artifacts",
// "clean break". The code says artifact everywhere: no op, column, component, capability, prompt
// or text says resource, and no alias keeps the old op names. Two things keep the word on purpose:
// the OAuth standard's own names (RFC 8707 resource, RFC 9728 protected resource metadata), and
// the one view rename that lands old ?v=resources links on the Artifacts app. Old migrations are
// append-only and are not read here.
import { expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';

const KEPT = [
	/oauth-protected-resource/g,
	/resource_metadata/g,
	/resourceMetadata/g,
	/\bresources: MCP_RESOURCES/g,
	/MCP_RESOURCES/g,
	/\bresource: config\.mcpUrl/g,
	/clientRegistration(Default|Allowed)Resources/g,
	/OAuth-protected MCP resource/g,
	/resources: 'artifacts'/g
];

test('nothing in the code says resource, outside the OAuth standard and the view rename', () => {
	const files = spawnSync('git', ['ls-files', 'api', 'src', 'mods', 'scripts'], {
		encoding: 'utf8'
	})
		.stdout.split('\n')
		.filter((f) => /\.(ts|tsx|svelte|md|json)$/.test(f));
	expect(files.length).toBeGreaterThan(100);
	const left = files.flatMap((f) =>
		readFileSync(f, 'utf8')
			.split('\n')
			.map((line, i) => [f, i + 1, KEPT.reduce((l, re) => l.replace(re, ''), line)] as const)
			.filter(([, , line]) => /resource/i.test(line))
			.map(([f, n, line]) => `${f}:${n}: ${line.trim()}`)
	);
	expect(left).toEqual([]);
});

test('no op keeps an old resource.* name', () => {
	// The ops' surface as golden keeps it (G-43: regenerated on every op change).
	const names = readdirSync('test/golden/surface/ops').map((f) => f.replace(/\.json$/, ''));
	expect(names.filter((n) => n.startsWith('resource.'))).toEqual([]);
	expect(names.filter((n) => n.startsWith('artifact.')).length).toBeGreaterThan(5);
});
