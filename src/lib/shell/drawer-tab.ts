// I-235: an aside's button in the bottom bar. Closed, it is a round dark control with the panel
// icon. While its drawer is open it is that drawer's close tab: the one half-circle shape
// (.close-tab in +layout.svelte), bulging away from the drawer's side, with a cross.

export type Side = 'left' | 'right';
/** The icons it shows (each one an IconName of Icon.svelte). Kept here, not imported, so plain
 *  TypeScript (gates, tests) reads this file without the Svelte compiler, as apps.ts does. */
type ToggleIcon = 'x' | 'panel-left' | 'panel-right';
/** Which way the tab bulges: out of the drawer's free edge. */
const BULGE = { left: 'right', right: 'left' } as const;
const PANEL = { left: 'panel-left', right: 'panel-right' } as const;

export function drawerToggle(
	side: Side,
	open: Side | null
): { class: string; icon: ToggleIcon; size: number } {
	const tab = open === side;
	return {
		class: tab ? `round control toggle close-tab ${BULGE[side]}` : 'round control toggle',
		icon: tab ? 'x' : PANEL[side],
		size: tab ? 16 : 20
	};
}
