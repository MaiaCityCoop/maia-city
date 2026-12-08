// I-154: one way in. There is no tab bar: every app opens from its Dashboard card, and the nav
// pill's home button leads back to the Dashboard. This list is the one registry of the apps: the
// Dashboard draws a card for each app the person may open, in this order.

export type AppView =
	'intents' | 'resources' | 'gates' | 'brain' | 'stories' | 'members' | 'membership';

export type App = {
	view: AppView;
	title: string;
	eyebrow: string;
	line: string;
	/** Who may open it: admins only, or anyone signed in. */
	who: 'admin' | 'anyone';
	/** The card's look in the Dashboard grid. */
	look: 'intents' | 'resources' | 'wide';
};

export const APPS: readonly App[] = [
	{
		view: 'intents',
		title: 'Intents',
		eyebrow: 'Work',
		line: 'Every piece of work from the first idea to live, with its goal, gates and trace.',
		who: 'admin',
		look: 'intents'
	},
	{
		view: 'resources',
		title: 'Resources',
		eyebrow: 'Library',
		line: 'Everything the work rests on: files we store and links elsewhere, read the same way.',
		who: 'admin',
		look: 'resources'
	},
	{
		view: 'gates',
		title: 'Skills',
		eyebrow: 'Law',
		line: 'What must be true before work counts as done, by Skill: tests, metrics and guidelines, judged on live.',
		who: 'admin',
		look: 'wide'
	},
	{
		view: 'brain',
		title: 'Brain',
		eyebrow: 'Memory',
		line: 'What every agent here remembers and believes, its journal and its notes to you. Agents write it; you read it.',
		who: 'admin',
		look: 'wide'
	},
	{
		view: 'stories',
		title: 'Stories',
		eyebrow: 'Voice',
		line: 'What happened, told on each platform: agents draft the posts, you approve them, Zernio publishes.',
		who: 'admin',
		look: 'wide'
	},
	{
		view: 'members',
		title: 'Members',
		eyebrow: 'People',
		line: 'Who is in Maia City and with which role, and who waits to join.',
		who: 'admin',
		look: 'wide'
	},
	{
		view: 'membership',
		title: 'Citizenship',
		eyebrow: 'Yours',
		line: 'Your own membership: where it stands, your plan, and what you paid for.',
		who: 'anyone',
		look: 'wide'
	}
];

/** The apps a person with this role may open, in the Dashboard's order. */
export function appsFor(role: string | undefined): App[] {
	return APPS.filter((a) => a.who === 'anyone' || role === 'admin');
}
