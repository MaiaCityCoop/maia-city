// I-265: the intent actor. One instance per intent (key: its id) owns the way from delegation to
// merged: waiting for the intents it needs, the worker's start, the schedule's start again for a PR
// that never opened, the PR link, a stalled PR waking its worker, the hand-back after a red main or
// next, and the merge. Every trigger is a message (worker.ts sends them); every start and wake is a
// fire of the Maia cloud worker task through the outbox (I-285), whose answer comes back as
// 'started'; the outbox traces a sent fire with its did, naming the task that took it (I-287). The handler is pure: what it needs to know of the world (what the intent waits for,
// whether this environment can fire, whether a session holds it or a fire already waits) comes in
// the message.
import * as z from 'zod';
import { defineActor, type Effect, registerActor, type Result } from '../actors';
import { fireText, wakeText } from '../cloud-worker';

/** What the caller read of the world: the task's token is here; the intent is held or a fire waits. */
const world = { fire: z.boolean(), busy: z.boolean().default(false) };
/** A start: the intent's name and title, what it still waits for (empty: nothing). */
const start = z.object({
	name: z.string().min(1).max(20),
	title: z.string().max(200),
	waits: z.string().max(2000).default(''),
	...world
});
const pr = z.number().int().positive();

/** Its name and title for the fire's words; the PR number stays on the intent alone (I-294). */
type Data = { name?: string; title?: string };

/** The fire through the claudeTasks adapter, did its trace once sent; its answer comes back as 'started'. */
const fire = (key: string, text: string, did: string): Effect => ({
	adapter: 'claudeTasks',
	write: { kind: 'fire', intent: key, text, did },
	reply: 'started'
});

/** Starts the worker now, or waits for what the intent needs and says so. */
function begin(key: string, data: Data, d: z.output<typeof start>): Result<Data> | void {
	const next = { ...data, name: d.name, title: d.title };
	if (d.waits)
		return {
			state: 'waiting',
			data: next,
			say: `Waits for ${d.waits}: its worker starts when they land`
		};
	// A session holds it, or a start already waits in the outbox: nothing more.
	if (d.busy) return;
	if (!d.fire)
		return { state: 'starting', data: next, say: `No cloud worker can start for ${d.name}` };
	return {
		state: 'starting',
		data: next,
		effects: [
			fire(
				key,
				fireText({ id: key, ...d }),
				`Cloud worker started for ${d.name}: live fired its task`
			)
		],
		say: `Cloud worker for ${d.name} waits in the outbox`
	};
}

const BEFORE_PR = ['idle', 'waiting', 'starting', 'started'];

export const intentActor = defineActor({
	kind: 'intent',
	description:
		"An intent's way from delegation to merged (I-265): it waits for the intents it needs, starts its cloud worker, links its PR, wakes the worker of a stalled PR and starts it again after a hand-back.",
	initial: 'idle',
	data: {} as Data,
	states: ['idle', 'waiting', 'starting', 'started', 'working', 'done'],
	transitions: [
		...(['idle', 'waiting', 'started', 'working', 'done'] as const).flatMap((f) => [
			[f, 'starting'] as [string, string],
			[f, 'waiting'] as [string, string]
		]),
		['starting', 'waiting'],
		['starting', 'started'],
		...BEFORE_PR.flatMap((f) => [
			[f, 'idle'] as [string, string],
			[f, 'working'] as [string, string],
			[f, 'done'] as [string, string]
		]),
		['working', 'done']
	].filter(([f, t]) => f !== t) as [string, string][],
	messages: {
		/** intent.delegate to Claude, or intent.needs dropping what it waited for. */
		delegate: start,
		/** The delegation was taken back. */
		withdraw: z.object({}),
		/** The last intent it waited for landed. */
		freed: start,
		/** The schedule: its PR never opened; start the worker again. */
		relaunch: start,
		/** A red main or next handed it back (ci.ts): a fresh start. */
		hand_back: start,
		/** The outbox sent the fire. */
		started: z.object({ ok: z.boolean(), effect: z.string() }),
		/** Its PR is linked: the work goes on there. */
		linked: z.object({ pr }),
		/** Its PR needs the worker again (api/stall.ts needs()): wake it. */
		stalled: z.object({ name: z.string().min(1).max(20), pr, why: z.string().max(200), ...world }),
		/** It merged (or went further): the flow ends. */
		landed: z.object({})
	},
	effects: ['claudeTasks'],
	story: {
		summary:
			'You delegate an intent; Live waits for what it needs and starts a cloud worker, which builds it and opens a PR; GitHub checks it and merges it into main; Live promotes it, you sign, and Live deploys it.',
		lanes: ['You', 'Live', 'Cloud worker', 'GitHub'],
		steps: [
			{
				id: 'delegate',
				lane: 'You',
				title: 'You delegate an intent',
				detail: 'to Claude',
				when: { person: 'delegate' },
				states: ['idle']
			},
			{
				id: 'wait',
				lane: 'Live',
				title: 'Live waits for its needs',
				detail: 'until they merge',
				when: { event: 'delegated' },
				states: ['waiting']
			},
			{
				id: 'start',
				lane: 'Live',
				title: 'Live starts a cloud worker',
				detail: 'fires its task',
				when: { event: 'needs merged' },
				states: ['starting', 'started'],
				via: 'claudeTasks'
			},
			{
				id: 'build',
				lane: 'Cloud worker',
				title: 'The worker builds it',
				detail: 'codes, tests, opens a PR',
				when: { event: 'task fired' }
			},
			{
				id: 'check',
				lane: 'GitHub',
				title: 'GitHub checks the PR',
				detail: 'the gates and the judge',
				when: { event: 'PR opened' },
				states: ['working']
			},
			{
				id: 'merge',
				lane: 'GitHub',
				title: 'It merges into main',
				detail: 'auto-merge, once green',
				when: { event: 'all green' },
				states: ['done']
			},
			{
				id: 'promote',
				lane: 'Live',
				title: 'Live promotes it to next',
				detail: 'a release proposal',
				when: { event: 'main green' }
			},
			{
				id: 'sign',
				lane: 'You',
				title: 'You sign the release',
				detail: 'with your passkey',
				when: { person: 'sign' }
			},
			{
				id: 'deploy',
				lane: 'Live',
				title: 'Live deploys it',
				detail: 'now on live',
				when: { event: 'signed' }
			}
		],
		loops: [
			{ from: 'check', to: 'build', label: 'red or conflict: a fix round' },
			{ from: 'check', to: 'start', label: 'stalled: wake the worker' },
			{ from: 'promote', to: 'start', label: 'red on next: handed back' }
		]
	},
	handle: ({ key, state, data }, m): Result<Data> | void => {
		const linked = state === 'working' || state === 'done';
		switch (m.type) {
			case 'delegate':
			case 'hand_back':
				return begin(key, data, m.payload);
			case 'freed':
				return state === 'waiting' ? begin(key, data, { ...m.payload, waits: '' }) : undefined;
			case 'relaunch':
				return linked ? undefined : begin(key, data, { ...m.payload, waits: '' });
			case 'withdraw':
				return linked ? undefined : { state: 'idle' };
			case 'started':
				// The outbox traced the fire it sent (its did); a wake's answer changes nothing here.
				return state === 'starting' ? { state: 'started' } : undefined;
			case 'linked':
				return { state: state === 'done' ? 'done' : 'working' };
			case 'stalled': {
				const { name, pr, why } = m.payload;
				if (!m.payload.fire || m.payload.busy) return;
				return {
					data: { ...data, name },
					effects: [
						fire(
							key,
							wakeText({ id: key, name }, pr, why),
							`Cloud worker woken for ${name}: PR #${pr}, ${why}`
						)
					],
					say: `Cloud worker for ${name} waits in the outbox`
				};
			}
			case 'landed':
				return { state: 'done' };
		}
	}
});

registerActor(intentActor);
