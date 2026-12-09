// I-191: one way out to a third party. Counts, in api, every network call made around the transport
// in api/services/transport.ts: the global fetch (fetch(...) or globalThis.fetch(...)), node's http
// or https request, and new WebSocket. Call egress(service, url, init) instead, and declare the
// service's hosts, timeout and retries in api/services/registry.ts. A client's own method named
// fetch (RedPill's attested connection, aci.fetch) is its transport and is not counted. Must be 0.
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
		return []; // a folder this checkout does not have calls nothing
	}
};

const TRANSPORT = 'api/services/transport.ts';
const CALLS: [string, RegExp][] = [
	['fetch', /(?:^|[^\w.$])fetch\s*\(|\bglobalThis\.fetch\s*\(/],
	['node http', /\bhttps?\.(?:request|get)\s*\(|from\s+['"](?:node:)?https?['"]/],
	['WebSocket', /\bnew\s+WebSocket\s*\(/]
];

let count = 0;
for (const f of walk('api')) {
	const path = f.replaceAll('\\', '/');
	if (!path.endsWith('.ts') || path.endsWith('.test.ts') || path === TRANSPORT) continue;
	readFileSync(f, 'utf8')
		.split('\n')
		.forEach((line, i) => {
			const t = line.trim();
			if (t.startsWith('//') || t.startsWith('*')) return;
			for (const [what, re] of CALLS)
				if (re.test(t)) {
					count++;
					console.error(
						`${path}:${i + 1} calls ${what} around the transport: use egress(service, url, init) from api/services/transport.ts and declare the service in api/services/registry.ts (I-191).`
					);
				}
		});
}
console.log(count);
