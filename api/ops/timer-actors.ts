// I-320: work that only needs a clock runs as actor timers on the engine's one schedule
// (/jobs/actors), not on clocks of its own that nobody counts.
// - nightly: the nightly CI and gate runs on main, once a day (they were ci.yml's and gates.yml's
//   own crons). Each run is a workflow dispatch through the outbox's GitHub adapter (I-249), the
//   write the healing pass already uses to start a missing run, so the two merge while unsent.
// - thumbnails: images stored before thumbnails existed (I-284) get theirs, a few every ten
//   minutes (it was /jobs/thumbnails, a Neon trigger of its own).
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
	story: {
		summary:
			'Once a day a schedule wakes the nightly actor, and GitHub runs CI and the gates on main.',
		lanes: ['Live', 'GitHub'],
		steps: [
			{
				id: 'wake',
				lane: 'Live',
				title: 'A schedule wakes the nightly runs',
				when: { schedule: true },
				states: ['running']
			},
			{
				id: 'dispatch',
				lane: 'Live',
				title: 'Live dispatches CI and the gates',
				detail: 'on main',
				when: { event: 'tick' },
				via: 'github'
			},
			{
				id: 'run',
				lane: 'GitHub',
				title: 'GitHub runs them on main',
				when: { event: 'workflow dispatched' }
			}
		]
	},
	handle: () => ({
		effects: NIGHTLY.map((workflow) => ({
			adapter: 'github' as const,
			write: { kind: 'heal' as const, action: { do: 'dispatch' as const, workflow, ref: 'main' } }
		})),
		say: 'Dispatched the nightly CI and gate runs on main'
	})
});

export const thumbnailsActor = defineActor({
	kind: 'thumbnails',
	description:
		'Backfills image thumbnails: every ten minutes its tick makes the missing ones, a few at a time.',
	initial: 'running',
	data: {},
	states: ['running'],
	transitions: [],
	messages: { tick: tickPayload },
	effects: ['thumbnails'],
	tick: { every_s: 600 },
	story: {
		summary:
			'Every ten minutes a schedule wakes the backfill, and Live makes a few missing image thumbnails.',
		lanes: ['Live'],
		steps: [
			{
				id: 'wake',
				lane: 'Live',
				title: 'A schedule wakes the backfill',
				when: { schedule: true },
				states: ['running']
			},
			{
				id: 'make',
				lane: 'Live',
				title: 'Live makes missing thumbnails',
				detail: 'a few at a time',
				when: { event: 'tick' },
				via: 'thumbnails'
			}
		]
	},
	handle: () => ({ effects: [{ adapter: 'thumbnails', write: { kind: 'backfill' } }] })
});

registerActor(nightlyActor);
registerActor(thumbnailsActor);
