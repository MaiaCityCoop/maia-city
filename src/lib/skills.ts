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
	'Brain',
	'Stories',
	'Billing'
] as const;
export type Skill = (typeof SKILLS)[number];

// I-103, I-130: some Skills own gates by path, whatever else those guard (one Skill per gate).
const OWNED: [prefix: string, skill: Skill][] = [
	['gates/brain', 'Brain'],
	['gates/content', 'Stories'],
	['gates/stories', 'Stories'],
	['gates/zernio', 'Stories'],
	['gates/billing', 'Billing']
];
export const owningSkill = (path: string) => OWNED.find(([p]) => path.startsWith(p))?.[1];
