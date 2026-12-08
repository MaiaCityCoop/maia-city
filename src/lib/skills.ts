// I-69: every gate and guideline belongs to one Skill. The board shows gates by Skill, and an
// agent loads the Skills an intent touches. One list for the database check, the op and the UI.
export const SKILLS = [
	'Security',
	'Delivery',
	'Coding',
	'Intent',
	'Interface',
	'avenMAIA',
	'Brain'
] as const;
export type Skill = (typeof SKILLS)[number];

/** What each Skill is about, one line. */
export const SKILL_LINES: Record<Skill, string> = {
	Security: 'Who may judge, report and sign; what can never be forged.',
	Delivery: 'How a change travels from PR to live: CI, the queue, promotion, release.',
	Coding: 'How the code is written: Bun and TypeScript, seams, one source of truth.',
	Intent: 'How work is defined, claimed, recorded and handed back on the board.',
	Interface: 'What people see: read-only views, the board, the numbers.',
	avenMAIA: "avenMAIA's chat, model, memory and what she may do.",
	Brain:
		'The shared brain: what it keeps, how it forgets, what it tells agents and what people see of it.'
};

/** I-103: a gate under gates/brain* belongs to Brain, whatever else it guards (one Skill per gate). */
export const isBrainPath = (path: string) => path.startsWith('gates/brain');
