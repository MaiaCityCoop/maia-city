export type ReadyIntent = {
	id: string;
	name: string;
	title: string;
	description: string;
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

declare module 'claude-code' {
	interface PluginState {
		maia: {
			board: Shaped<BoardState>;
			claim: Shaped<HeldClaim | null>;
			worker: Shaped<WorkerState>;
		};
	}
}
