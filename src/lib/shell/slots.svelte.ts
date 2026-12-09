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
 * pane) follows the view's state; a refresh of the view's data leaves an open drawer open.
 */
export function useShell(slots: () => Slots) {
	let mine: Slots = {};
	$effect(() => {
		mine = slots();
		shell.title = mine.title ?? null;
		shell.back = mine.back ?? null;
		shell.left = mine.left ?? null;
		shell.right = mine.right ?? null;
		closeIfGone();
	});
	// When the view goes: take back only what it set (the next view may already have handed in its own).
	$effect(() => () => {
		if (shell.back === (mine.back ?? null)) shell.back = null;
		if (shell.left === (mine.left ?? null)) shell.left = null;
		if (shell.right === (mine.right ?? null)) shell.right = null;
		if (shell.title === (mine.title ?? null)) shell.title = null;
		closeIfGone();
	});
}

/** An open drawer whose aside went closes with it. */
function closeIfGone() {
	if (shell.open && !shell[shell.open]) shell.open = null;
}

/** Opens a drawer, or closes it when it is the open one. */
export const toggle = (side: Side) => (shell.open = shell.open === side ? null : side);
