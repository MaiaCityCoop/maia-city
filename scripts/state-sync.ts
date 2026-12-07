// State sync (I-9, I-10) is bookkeeping, not a gate. The runner always comes from main, so
// it can call a state op before live serves it: that is skipped with a warning. Any other
// failure still fails the run.

/** A /ci/:op call live answered with an error. */
export class OpCallError extends Error {
	constructor(
		readonly op: string,
		readonly status: number,
		readonly code: string
	) {
		super(`${op}: ${status} ${code}`);
	}
}

/** Runs a state-op call; null when live does not serve that op yet. */
export async function tolerant<T>(op: string, f: () => Promise<T>): Promise<T | null> {
	try {
		return await f();
	} catch (e) {
		if (e instanceof OpCallError && e.status === 404 && e.code === 'unknown_op') {
			console.log(`::warning::live does not serve ${op} yet; intent states not synced this run`);
			return null;
		}
		throw e;
	}
}
