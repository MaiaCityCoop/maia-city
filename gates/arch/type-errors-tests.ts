// I-90: gates, test and e2e are typechecked, and their errors only fall. On 2026-12-08 tsc found
// 33 in them (tsconfig.tests.json, strict); nothing had checked them. Prints the count; the rule
// is <= 33 and the ratchet tightens it with every fix.
export {};

const p = Bun.spawnSync(['bunx', 'tsc', '-p', 'tsconfig.tests.json', '--pretty', 'false']);
const out = p.stdout.toString() + p.stderr.toString();
const errors = out.split('\n').filter((l) => /error TS\d+/.test(l));
for (const e of errors) console.error(e);
if (p.exitCode !== 0 && !errors.length) throw new Error(`tsc failed without errors: ${out}`);
console.log(errors.length);
