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
	story: {
		summary: 'Every 4 hours a schedule wakes the brain, and Live runs the upkeep that is due.',
		lanes: ['Live'],
		steps: [
			{
				id: 'wake',
				lane: 'Live',
				title: 'A schedule wakes the brain',
				when: { schedule: true },
				states: ['running']
			},
			{
				id: 'upkeep',
				lane: 'Live',
				title: 'Live runs the upkeep due',
				detail: 'decay, links, lessons',
				when: { event: 'tick' },
				via: 'brain'
			}
		]
	},
	handle: () => ({ effects: [{ adapter: 'brain', write: { kind: 'upkeep' } }] })
});

registerActor(brainActor);
