// How one gate is measured (I-268): the one copy, shared by CI's gate runner and the local
// `bun run gates:changed`. A run gets a clean environment, the gate's 60 s limit and a test
// gate its own bunfig and JUnit report (I-92); a metric prints its number as its last line.
import { GATE_TIMEOUT_MS, readReport, testCommand, testFiles, testValue } from './gate-results';

const MAX_LOG = 1024 * 1024;

export type Measurable = { runner: 'test' | 'metric'; spec: { path: string; name?: string } };

/** Runs a command in the workspace with nothing from CI in its environment. */
export async function run(ws: string, cmd: string[]) {
	const started = performance.now();
	const p = Bun.spawn(cmd, {
		cwd: ws,
		timeout: GATE_TIMEOUT_MS,
		stdout: 'pipe',
		stderr: 'pipe',
		env: {
			PATH: process.env.PATH ?? '',
			HOME: process.env.HOME ?? '/tmp',
			TZ: 'UTC',
			MAIA_SEED: '1',
			CI: 'true'
		}
	});
	const [stdout, stderr] = await Promise.all([
		new Response(p.stdout).text(),
		new Response(p.stderr).text()
	]);
	const code = await p.exited;
	return {
		code,
		signal: p.signalCode,
		out: stdout,
		log: `${stdout}\n${stderr}`.slice(-MAX_LOG),
		ms: Math.round(performance.now() - started)
	};
}

/** One gate's value in the workspace: a test gate 1 or 0, a metric its number (NaN when it printed none). */
export async function measure(ws: string, g: Measurable) {
	if (g.runner === 'test') {
		const files = testFiles();
		const r = await run(ws, testCommand(g.spec, files));
		return { value: testValue(r.code, readReport(files), g.spec), ms: r.ms, log: r.log };
	}
	const r = await run(ws, ['bun', g.spec.path]);
	const last = r.out.trim().split('\n').at(-1)?.trim() ?? '';
	const value = r.code === 0 && /^-?\d+(\.\d+)?$/.test(last) ? Number(last) : Number.NaN;
	return { value, ms: r.ms, log: r.log };
}
