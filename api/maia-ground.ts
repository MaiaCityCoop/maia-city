// What avenMAIA changed is read from the ops that ran, never from her words (I-55). Seen
// 2026-12-07: she answered "all delegated" with no call made, copying the "[tools used: ...]"
// line her past answers carried in context. Pure, so it is tested without a model.

type Result = { op: string; ok: boolean };

/** A line in the model's own text that pretends to be a tool record: dropped from replies. */
const TOOL_LINE = /^[ \t]*\[tools? used:[^\]\n]*\][ \t]*$/gim;

/** Her reply without any tool record she wrote herself. */
export const stripToolLines = (text: string) =>
	text
		.replace(TOOL_LINE, '')
		.replace(/\n{3,}/g, '\n\n')
		.trim();

/** Successful mutations among an execute call's results, each as "op" or "op target". */
export function changesOf(
	calls: { op: string; input?: Record<string, unknown> }[],
	results: Result[],
	isMutation: (op: string) => boolean
) {
	return results.flatMap((r, i) => {
		if (!r.ok || !isMutation(r.op)) return [];
		const target = calls[i]?.input?.intent ?? calls[i]?.input?.id;
		return [target === undefined ? r.op : `${r.op} ${String(target)}`];
	});
}

/** The record of a turn as the ops wrote it: what the chat shows and the model is told. */
export const changeNote = (changes: string[]) =>
	changes.length ? `Changed: ${changes.join(', ')}.` : 'Nothing was changed.';
