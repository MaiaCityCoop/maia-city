// I-320: the nightly CI and gate runs on main, once a day, as an actor timer on the engine's one
// schedule (they were ci.yml's and gates.yml's own crons, a second and third clock nobody counted).
// Each run is a workflow dispatch through the outbox's GitHub adapter (I-249), the write the healing
// pass already uses to start a missing run, so the two merge while unsent.
import { defineActor, registerActor, tickPayload } from '../actors';

/** The workflows run every night on main. */
export const NIGHTLY = ['ci', 'gates'] as const;

export const nightlyActor = defineActor({
	kind: 'nightly',
	description:
		'Starts the nightly CI and gate runs on main: once a day its tick dispatches each workflow once.',
	initial: 'running',
	data: {},
	states: ['running'],
	transitions: [],
	messages: { tick: tickPayload },
	effects: ['github'],
	tick: { every_s: 86_400 },
	handle: () => ({
		effects: NIGHTLY.map((workflow) => ({
			adapter: 'github' as const,
			write: { kind: 'heal' as const, action: { do: 'dispatch' as const, workflow, ref: 'main' } }
		})),
		say: 'Dispatched the nightly CI and gate runs on main'
	})
});

registerActor(nightlyActor);
