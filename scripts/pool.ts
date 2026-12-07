// I-66: gates are measured side by side. inParallel runs f over items with at most `limit` in
// flight and returns the results in the items' order, whatever order they finish in.
export async function inParallel<T, R>(
	items: T[],
	limit: number,
	f: (item: T) => Promise<R>
): Promise<R[]> {
	const out = new Array<R>(items.length);
	let next = 0;
	const lane = async () => {
		while (next < items.length) {
			const i = next++;
			out[i] = await f(items[i]);
		}
	};
	await Promise.all(Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, lane));
	return out;
}
