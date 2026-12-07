// G-27 (I-21) A failed end-to-end run leaves its evidence: Playwright keeps the trace of a
// failed test, and CI uploads the results when the e2e step fails.
import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';

test('Playwright retains the trace and screenshots of a failed test', async () => {
	const config = (await import('../playwright.config')).default;
	expect(config.use?.trace).toBe('retain-on-failure');
	expect(config.use?.screenshot).toBe('only-on-failure');
});

test('CI uploads the test results when the e2e step fails', () => {
	// eslint-disable-next-line @typescript-eslint/no-explicit-any
	const wf = Bun.YAML.parse(readFileSync('.github/workflows/ci.yml', 'utf8')) as any;
	// I-96: the end-to-end test is its own job.
	const steps: { uses?: string; if?: string; with?: { path?: string } }[] = wf.jobs.e2e.steps;
	const upload = steps.find((s) => s.uses?.startsWith('actions/upload-artifact@'));
	expect(upload).toBeTruthy();
	expect(upload!.if).toContain('failure()');
	expect(String(upload!.with?.path)).toContain('test-results');
});
