export type HeldClaim = {
	intent: string;
	name: string;
	title: string;
	token: number;
	expiresAt: string;
};
/** I-54: whether session files go on the claimed intent. */
export type MediaState = { on: boolean };

declare module 'claude-code' {
	interface PluginState {
		maia: {
			claim: Shaped<HeldClaim | null>;
			media: Shaped<MediaState>;
		};
	}
}
