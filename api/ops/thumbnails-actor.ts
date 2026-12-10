// I-320: images stored before thumbnails existed (I-284) get theirs, a few every ten minutes, as an
// actor timer on the engine's one schedule (it was /jobs/thumbnails, a Neon trigger of its own).
import { defineActor, registerActor, tickPayload } from '../actors';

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
	handle: () => ({ effects: [{ adapter: 'thumbnails', write: { kind: 'backfill' } }] })
});

registerActor(thumbnailsActor);
