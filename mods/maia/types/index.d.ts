export type ReadyIntent = {
	id: string;
	name: string;
	title: string;
	/** Left out by intent.queue (I-162): the board does not need it. */
	description?: string;
	state: string;
};
export type HeldClaim = {
	intent: string;
	name: string;
	title: string;
	token: number;
	expiresAt: string;
};
export type BoardState = {
	ready: ReadyIntent[];
	delegated: ReadyIntent[];
	error: string | null;
	checkedAt: string | null;
};

export type WorkerState = { on: boolean };
/** I-54: whether session files go on the claimed intent. */
export type MediaState = { on: boolean };

declare module 'claude-code' {
	interface PluginState {
		maia: {
			board: Shaped<BoardState>;
			claim: Shaped<HeldClaim | null>;
			worker: Shaped<WorkerState>;
			media: Shaped<MediaState>;
		};
	}
}
