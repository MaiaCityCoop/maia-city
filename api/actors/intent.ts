// I-265: the intent actor. One instance per intent (key: its id) owns the way from delegation to
// merged: waiting for the intents it needs, the worker's start (the task's fire, or GitHub's draft
// dispatch), the schedule's relaunch of a draft that never opened, the PR link, a stalled PR waking
// its worker (the needs-fixing label), the hand-back after a red main or next, and the merge. Every
// trigger is a message (api/ops/worker.ts sends them); every write is an effect through the outbox,
// and the outbox's answer comes back as 'started'. The handler is pure: what it needs to know of the
// world (what the intent waits for, which port this environment has) comes in the message.
import * as z from 'zod';
import { fireText } from '../cloud-worker';
import { LABEL } from '../stall';
import { defineActor, type Effect, registerActor, type Result } from './index';

/** How this environment starts a worker: the task's fire, GitHub's dispatch, or not at all. */
const via = z.enum(['fire', 'dispatch', 'none']);
/** A start: the intent's name and title, what it still waits for (empty: nothing), the port. */
const start = z.object({
	name: z.string().min(1).max(20),
	title: z.string().max(200),
	waits: z.string().max(2000).default(''),
	via
});
const pr = z.number().int().positive();

type Data = { name?: string; title?: string; pr?: number };

/** The effect that starts the worker by this port; none where the environment has no port. */
function starting(key: string, d: z.output<typeof start>): Effect[] {
	if (d.via === 'fire')
		return [
			{
				adapter: 'claudeTasks',
				write: { kind: 'fire', intent: key, text: fireText({ id: key, ...d }) },
				reply: 'started'
			}
		];
	if (d.via === 'dispatch')
		return [
			{
				adapter: 'github',
				write: {
					kind: 'dispatch',
					event: 'intent-delegated',
					payload: { intent: key, name: d.name, title: d.title },
					subject: key
				},
				reply: 'started'
			}
		];
	return [];
}

/** Starts the worker now, or waits for what the intent needs and says so. */
function begin(key: string, data: Data, d: z.output<typeof start>): Result<Data> {
	const next = { ...data, name: d.name, title: d.title };
	if (d.waits)
		return {
			state: 'waiting',
			data: next,
			say: `Waits for ${d.waits}: its worker starts when they land`
		};
	const effects = starting(key, d);
	return {
		state: 'starting',
		data: next,
		effects,
		say: effects.length ? `Cloud worker for ${d.name} waits in the outbox` : undefined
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
		/** The schedule: its draft never opened; start the worker again. */
		relaunch: start,
		/** A red main or next handed it back (ci.ts): a fresh start. */
		hand_back: start,
		/** The outbox sent the start (the effect's key says which port). */
		started: z.object({ ok: z.boolean(), effect: z.string() }),
		/** Its PR is linked: the work goes on there. */
		linked: z.object({ pr }),
		/** Its PR needs the worker again (api/stall.ts needs()). */
		stalled: z.object({ pr, why: z.string().max(200) }),
		/** It merged (or went further): the flow ends. */
		landed: z.object({})
	},
	effects: ['claudeTasks', 'github'],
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
			case 'started': {
				if (state !== 'starting') return;
				const name = data.name ?? 'the intent';
				return {
					state: 'started',
					say: m.payload.effect.startsWith('fire:')
						? `Cloud worker started for ${name}: live fired its task`
						: `Cloud worker asked for ${name}: its draft PR opens on GitHub`
				};
			}
			case 'linked':
				return {
					state: state === 'done' ? 'done' : 'working',
					data: { ...data, pr: m.payload.pr }
				};
			case 'stalled':
				return {
					effects: [
						{ adapter: 'github', write: { kind: 'label', pr: m.payload.pr, label: LABEL } }
					],
					say: `PR #${m.payload.pr} needs its worker: ${m.payload.why}`
				};
			case 'landed':
				return { state: 'done' };
		}
	}
});

registerActor(intentActor);
