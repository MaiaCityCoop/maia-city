// The intent stages and the board's columns (I-43), with no runtime dependencies so gates can
// import them. Columns are the states plus one derived column: Delegated, for ideas that are
// delegated to an agent or claimed by one. It is not a state; nothing is ever stored as it.
export const STATES = [
	'idea',
	'defined',
	'working',
	'merged',
	'testing',
	'proposal',
	'live'
] as const;
export type State = (typeof STATES)[number] | 'archived';

export const STATE_LABEL: Record<State, string> = {
	idea: 'Idea',
	defined: 'Define',
	working: 'Working',
	merged: 'Merged',
	testing: 'Testing',
	proposal: 'Proposal',
	live: 'Live',
	archived: 'Archived'
};

/** What each stage means, in a line. */
export const STATE_HINT: Record<State, string> = {
	idea: 'Captured, not yet defined.',
	defined: 'Goal and gates written and signed.',
	working: 'Claimed by an agent, on its own branch.',
	merged: 'Integrated into main.',
	testing: 'On next, tested with real data.',
	proposal: 'Tested, waiting for a passkey signature.',
	live: 'Released to everyone.',
	archived: 'Dropped, kept for the record.'
};

export const COLUMNS = ['idea', 'delegated', ...STATES.slice(1)] as const;
export type Column = (typeof COLUMNS)[number];

export const COLUMN_LABEL: Record<Column, string> = { ...STATE_LABEL, delegated: 'Delegated' };
export const COLUMN_HINT: Record<Column, string> = {
	...STATE_HINT,
	delegated: 'Ideas an agent was asked to define, or is defining now.'
};

/** Where a card sits: a delegated or claimed idea under Delegated, everything else by its state. */
export function columnOf(
	i: { state: State; delegate_to?: string | null },
	claimed: boolean
): Column | 'archived' {
	if (i.state === 'idea' && (i.delegate_to || claimed)) return 'delegated';
	return i.state;
}
