// G (I-427) api.maia.city serves live's API: a Neon custom domain whose CNAME is kept as code in
// the Hetzner DNS script (scripts/hetzner-dns.sh, applied by dns.yml), in both its API branches.
import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';

const script = readFileSync('scripts/hetzner-dns.sh', 'utf8');

test("the script points api.maia.city at Neon's custom domain target", () => {
	expect(script).toMatch(/^API_CNAME=fn-custom-domains\.[a-z0-9-]+\.aws\.neon\.tech\.$/m);
});

test('both the Cloud DNS and the legacy branch set the api CNAME', () => {
	expect(script).toContain('set_rrset api CNAME "$API_CNAME"');
	expect(script).toContain('add api CNAME "$API_CNAME"');
});
