// The intent stages and the board's columns (I-43, I-58), with no runtime dependencies so gates
// can import them. Columns are the states plus one derived column: Waiting (key delegated), for delegated ideas waiting
// for an agent to claim them. It is not a state; nothing is ever stored as it. The flow: Idea,
// Waiting (delegated, not yet claimed), Define (claimed and being defined), Working (from when it builds).
/**
 * The board's word for each state, in the lifecycle's order. The lifecycle itself (the states, their
 * sets and moves) is declared once in api/intent-lifecycle.ts (I-294), which the UI may not import
 * (G-183); gates/intent-lifecycle.test.ts holds these keys to it.
 */
export const STATE_LABEL = {
	idea: 'Idea',
	defined: 'Define',
	working: 'Working',
	merged: 'Merged',
	proposal: 'Proposal',
	shipping: 'Shipping',
	live: 'Live',
	archived: 'Archived'
} as const satisfies Record<string, string>;
export type State = keyof typeof STATE_LABEL;

/** The board's stages: every state but archived, in order. */
export const STATES = (Object.keys(STATE_LABEL) as State[]).filter(
	(s): s is Exclude<State, 'archived'> => s !== 'archived'
);

/** What each stage means, in a line. */
export const STATE_HINT: Record<State, string> = {
	idea: 'Captured, not yet defined.',
	defined: 'Being defined by the agent that claimed it, or defined and waiting for one.',
	working: 'Being built, on its own branch; every intent with an open PR.',
	merged: 'Integrated into main; on next while next checks it.',
	proposal: 'On next and every check passed: waiting for your passkey signature.',
	shipping: 'Signed; the release to live is running.',
	live: 'Released to everyone.',
	archived: 'Dropped, kept for the record.'
};

export const COLUMNS = ['idea', 'delegated', ...STATES.slice(1)] as const;
export type Column = (typeof COLUMNS)[number];

export const COLUMN_LABEL: Record<Column, string> = { ...STATE_LABEL, delegated: 'Waiting' };
export const COLUMN_HINT: Record<Column, string> = {
	...STATE_HINT,
	delegated: 'Delegated to an agent, waiting to be claimed.'
};

/**
 * Where a card sits (I-58): a claimed idea is being defined, so it sits under Define; a delegated
 * one nobody holds yet sits under Waiting; everything else by its state.
 */
export function columnOf(
	i: { state: State; delegate_to?: string | null },
	claimed: boolean
): Column | 'archived' {
	if (i.state !== 'idea') return i.state;
	if (claimed) return 'defined';
	return i.delegate_to ? 'delegated' : 'idea';
}
