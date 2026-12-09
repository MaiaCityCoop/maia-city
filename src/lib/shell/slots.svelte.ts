// I-196: the one app shell's slots. A view hands the shell what goes around its content, and the
// shell alone draws it: the record's title for the top bar (a detail view), its back button for
// the bottom bar, and its left (sub-nav, sections) and right (metadata, details) asides, drawn as
// columns on a wide screen and as slide-in drawers on phone and tablet. No view draws an <aside>,
// a page heading or a back button of its own.
import type { Snippet } from 'svelte';

export type Side = 'left' | 'right';

export type Slots = {
	/** The record's name for the top bar, on a detail view; an app's title comes from apps.ts. */
	title?: string | null;
	back?: Snippet;
	left?: Snippet;
	right?: Snippet;
};

export const shell = $state<{
	title: string | null;
	back: Snippet | null;
	left: Snippet | null;
	right: Snippet | null;
	/** The drawer open on a narrow screen, if any. */
	open: Side | null;
}>({ title: null, back: null, left: null, right: null, open: null });

/**
 * Called once in a view's script: hands the shell the view's slots while it is shown, and takes
 * them back when it goes. `slots` is read in an effect, so a slot that comes and goes (a detail
 * pane) follows the view's state.
 */
export function useShell(slots: () => Slots) {
	$effect(() => {
		const s = slots();
		shell.title = s.title ?? null;
		shell.back = s.back ?? null;
		shell.left = s.left ?? null;
		shell.right = s.right ?? null;
		if (shell.open && !shell[shell.open]) shell.open = null;
		return () => {
			// Only what this view set: the next view may already have handed in its own.
			if (shell.back === (s.back ?? null)) shell.back = null;
			if (shell.left === (s.left ?? null)) shell.left = null;
			if (shell.right === (s.right ?? null)) shell.right = null;
			if (shell.title === (s.title ?? null)) shell.title = null;
			shell.open = null;
		};
	});
}

/** Opens a drawer, or closes it when it is the open one. */
export const toggle = (side: Side) => (shell.open = shell.open === side ? null : side);
