// I-154: one way in. There is no menu at the top: every app opens from its Dashboard tile, and the
// nav pill's home button leads back to the Dashboard. This list is the one registry of the apps:
// the Dashboard draws a compact tile (icon, title, one count line) for each app the person may
// open, in this order.

export type AppView =
	| 'intents'
	| 'resources'
	| 'gates'
	| 'brain'
	| 'stories'
	| 'members'
	| 'membership'
	| 'inbox'
	| 'automations';

/** The drawn icons a tile may show (each one is an IconName of Icon.svelte). Kept here, not imported,
 *  so plain TypeScript (gates, tests) reads this file without the Svelte compiler. */
export type AppIcon =
	'working' | 'file' | 'gauge' | 'memory' | 'story' | 'people' | 'mail' | 'badge' | 'path';

export type App = {
	view: AppView;
	title: string;
	icon: AppIcon;
	/** Who may open it: admins only, or anyone signed in. */
	who: 'admin' | 'anyone';
	/** The tile's line when the app has no count of its own. */
	note: string;
};

export const APPS: readonly App[] = [
	{ view: 'intents', title: 'Intents', icon: 'working', who: 'admin', note: 'Work in flight' },
	{ view: 'resources', title: 'Resources', icon: 'file', who: 'admin', note: 'Files and links' },
	{ view: 'gates', title: 'Skills', icon: 'gauge', who: 'admin', note: 'Gates by Skill' },
	{ view: 'brain', title: 'Brain', icon: 'memory', who: 'admin', note: 'What agents remember' },
	{ view: 'stories', title: 'Stories', icon: 'story', who: 'admin', note: 'Posts by platform' },
	{ view: 'members', title: 'Members', icon: 'people', who: 'admin', note: 'People and roles' },
	{ view: 'inbox', title: 'Inbox', icon: 'mail', who: 'admin', note: 'Every mail in and out' },
	{
		view: 'automations',
		title: 'Automations',
		icon: 'path',
		who: 'admin',
		note: 'Every mail flow'
	},
	{
		view: 'membership',
		title: 'Citizenship',
		icon: 'badge',
		who: 'anyone',
		note: 'Your membership'
	}
];

/** The apps a person with this role may open, in the Dashboard's order. */
export function appsFor(role: string | undefined): App[] {
	return APPS.filter((a) => a.who === 'anyone' || role === 'admin');
}
