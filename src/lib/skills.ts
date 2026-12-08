// I-69: every gate and guideline belongs to one Skill. The board shows gates by Skill, and an
// agent loads the Skills an intent touches. One list for the database check, the op and the UI;
// what each is about lives once, in the skill table's line (I-103).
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

/** I-103: a gate under gates/brain* belongs to Brain, whatever else it guards (one Skill per gate). */
export const isBrainPath = (path: string) => path.startsWith('gates/brain');
