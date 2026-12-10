// I-267: the shared brain's upkeep as an actor: every 4 hours its tick runs one cycle through the
// outbox's brain adapter (what /jobs/brain-upkeep did); upkeep() still runs only what is due.
import { defineActor, registerActor, tickPayload } from '../actors';

export const brainActor = defineActor({
	kind: 'brain',
	description:
		'Keeps the shared brain: every 4 hours a tick runs the upkeep that is due (decay, linking, lessons; deep once a day).',
	initial: 'running',
	data: {},
	states: ['running'],
	transitions: [],
	messages: { tick: tickPayload },
	effects: ['brain'],
	tick: { every_s: 4 * 3600 },
	handle: () => ({ effects: [{ adapter: 'brain', write: { kind: 'upkeep' } }] })
});

registerActor(brainActor);
