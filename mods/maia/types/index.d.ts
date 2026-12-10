export type HeldClaim = {
	intent: string;
	name: string;
	title: string;
	token: number;
	expiresAt: string;
};

declare module 'claude-code' {
	interface PluginState {
		maia: {
			claim: Shaped<HeldClaim | null>;
		};
	}
}
