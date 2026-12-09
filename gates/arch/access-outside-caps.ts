// G (I-172) Access is decided in one place: capabilities, denied unless granted (api/access).
// Counts access decisions made anywhere else under api/: each one is a rule that the single
// source of truth does not hold, and the place where "open by default" comes back.
//   - a principal's role compared in code: user.role, liveRole, op.role, role === 'admin';
//   - agent-or-person gating: a condition on user.agent;
//   - hand-written lists of op names (MAIA_OPS, CI_WORKFLOW_OPS, the billing runner's set);
//   - per-op exposure flags (mcp: false), which say who may see an op outside the grants.
// Seen 2026-12-09: five mechanisms side by side, 57 decisions. Must be 0 from the day it is active,
// not a ratchet: it lands with the change that moves every one of them into capabilities (I-173).
import { Glob } from 'bun';

const RULES: [string, RegExp][] = [
	[
		'role compared',
		/\b(?:user|op|now\??)\.(?:role|liveRole)\s*[!=]==|\brole\s*[!=]==\s*'(?:admin|traveler|citizen|ci)'/
	],
	[
		'agent gated',
		/\buser\.agent\b.*(?:&&|\|\||\)\s*(?:throw|return|\{|$))|\b(?:if|while)\s*\(.*\buser\.agent\b/
	],
	['op names listed', /new Set\(\[\s*'[a-z-]+\.[a-z.-]+'/],
	['exposure flag', /\bmcp\s*(?::\s*false|[!=]==\s*false)/]
];
/** A multi-line `new Set([` whose first entry is an op name: MAIA_OPS's shape. */
const LISTED_ACROSS = /new Set\(\[\s*\n\s*'[a-z-]+\.[a-z.-]+'/g;

let count = 0;
const found: string[] = [];
for (const f of new Glob('api/**/*.ts').scanSync('.')) {
	if (f.startsWith('api/access/') || f.endsWith('.test.ts')) continue;
	const text = await Bun.file(f).text();
	text.split('\n').forEach((line, i) => {
		const t = line.trim();
		if (t.startsWith('//') || t.startsWith('*')) return;
		for (const [what, re] of RULES)
			if (re.test(t)) {
				count++;
				found.push(`${f}:${i + 1} ${what}`);
				break;
			}
	});
	count += (text.match(LISTED_ACROSS) ?? []).length;
	for (const m of text.matchAll(LISTED_ACROSS)) found.push(`${f}@${m.index} op names listed`);
}
if (process.env.VERBOSE) console.error(found.join('\n'));
console.log(count);
