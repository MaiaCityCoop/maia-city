// I-261: the actor engine's pure core (slice 1 of I-258). An actor kind declares its states, its
// transitions, the messages it accepts (zod) and the adapters its effects may go through; its handler
// is pure: (state, message) -> { state, data, effects, send }. This file holds the declarations and
// checks a handler's answer against them; api/ops/actors.ts commits it (the engine's only database
// code, G-34), and the outbox (api/ops/forge-outbox.ts) is its only way out.
import * as z from 'zod';
import type { Write } from '../ops/forge-outbox';

/** The ports an effect may go through: each sends one kind of outbox write under its own budget. */
export const ADAPTERS = {
	github: ['check', 'dispatch', 'automerge', 'heal', 'label'],
	claudeTasks: ['fire'],
	/** I-262: a mail of a flow, sent by Postmark (or kept in the process where no token is set). */
	postmark: ['mail'],
	/** I-264: Zernio, which publishes our posts. */
	zernio: ['publish', 'read', 'reschedule', 'cancel'],
	/** I-264: our own Stories store, for what a pure handler may not write itself (a post's link). */
	stories: ['link']
} as const satisfies Record<string, readonly Write['kind'][]>;
export type Adapter = keyof typeof ADAPTERS;

/** The adapter a write goes through. */
export const adapterOf = (kind: Write['kind']): Adapter =>
	(Object.keys(ADAPTERS) as Adapter[]).find((a) =>
		(ADAPTERS[a] as readonly string[]).includes(kind)
	)!;

/** An effect: one outbox write through its adapter; reply names the message its answer comes back as. */
export type Effect = { adapter: Adapter; write: Write; reply?: string };

/** A message the handler sends: to itself unless kind or key say otherwise; delay_s makes it a timer. */
export type Outgoing = {
	kind?: string;
	key?: string;
	type: string;
	payload?: unknown;
	delay_s?: number;
};

/** What a handler sees of its instance. */
export type ActorState<D = unknown> = { kind: string; key: string; state: string; data: D };

type Messages = Record<string, z.ZodType>;

/** One message as the handler sees it: typed by its declaration; attempt counts from 1. */
export type Message<M extends Messages> = {
	[T in keyof M & string]: { type: T; payload: z.output<M[T]>; attempt: number; seq: number };
}[keyof M & string];

/**
 * What a handler answers: every field optional (no change, nothing out). I-265: say is what happened,
 * in words: the title of the step's trace record instead of "type: from -> to".
 */
export type Result<D> = {
	state?: string;
	data?: D;
	effects?: Effect[];
	send?: Outgoing[];
	say?: string;
};

export type Actor<D = unknown, M extends Messages = Messages> = {
	kind: string;
	description: string;
	initial: string;
	data: D;
	states: string[];
	/** Declared [from, to] pairs; staying in the same state needs no declaration. */
	transitions: [string, string][];
	messages: M;
	effects: Adapter[];
	handle: (state: ActorState<D>, message: Message<M>) => Result<D> | void;
};

export const defineActor = <D, M extends Messages>(a: Actor<D, M>) => a;

/** A message before its declaration types it: what the engine holds. */
export type AnyMessage = { type: string; payload: unknown; attempt: number; seq: number };
/** An actor kind with its types erased, as the registry keeps it. */
export type AnyActor = Omit<Actor, 'handle'> & {
	handle: (state: ActorState, message: AnyMessage) => Result<unknown> | void;
};

const registry = new Map<string, AnyActor>();

/** Makes an actor kind known to the engine; a second registration of a kind replaces the first. */
export function registerActor<D, M extends Messages>(a: Actor<D, M>) {
	for (const [from, to] of a.transitions)
		if (!a.states.includes(from) || !a.states.includes(to))
			throw new Error(`actor ${a.kind}: transition ${from} -> ${to} names an undeclared state`);
	if (!a.states.includes(a.initial)) throw new Error(`actor ${a.kind}: undeclared initial state`);
	registry.set(a.kind, {
		...a,
		handle: (st, m) => a.handle(st as ActorState<D>, m as Message<M>)
	});
}

export const actorKind = (kind: string) => registry.get(kind);

/** The declarations as plain data: what the flow view draws and agents read (I-258). */
export const declarations = () =>
	[...registry.values()].map((a) => ({
		kind: a.kind,
		description: a.description,
		initial: a.initial,
		states: [...a.states],
		transitions: a.transitions.map(([f, t]) => [f, t] as [string, string]),
		messages: Object.fromEntries(
			Object.entries(a.messages).map(([t, s]) => [t, z.toJSONSchema(s, { io: 'input' })])
		),
		effects: [...a.effects]
	}));

/** Why a message or a handler's answer is refused. */
export class Refused extends Error {}

/** A message checked against its actor's declaration: the parsed payload, or why it is refused. */
export function parseMessage(kind: string, type: string, payload: unknown) {
	const actor = registry.get(kind);
	if (!actor) throw new Refused('unknown_actor');
	const schema = actor.messages[type];
	if (!schema) throw new Refused('unknown_message');
	const parsed = schema.safeParse(payload ?? {});
	if (!parsed.success) throw new Refused('bad_payload');
	return parsed.data;
}

/** A sent message, resolved to its addressee and checked. */
export type Delivery = {
	kind: string;
	key: string;
	type: string;
	payload: unknown;
	delay_s: number;
};

/**
 * Runs the pure handler and checks its answer against the declaration: the transition, the
 * adapters, every sent message. Throws Refused for an answer the declaration does not allow; a
 * handler's own error passes through (the engine retries those).
 */
export function decide(actor: AnyActor, s: ActorState, m: AnyMessage) {
	const r = actor.handle(s, m) ?? {};
	const to = r.state ?? s.state;
	if (to !== s.state && !actor.transitions.some(([f, t]) => f === s.state && t === to))
		throw new Refused(`undeclared transition ${s.state} -> ${to}`);
	const effects = r.effects ?? [];
	for (const e of effects) {
		if (!actor.effects.includes(e.adapter)) throw new Refused(`undeclared adapter ${e.adapter}`);
		if (adapterOf(e.write.kind) !== e.adapter)
			throw new Refused(`${e.write.kind} does not go through ${e.adapter}`);
		if (e.reply && !actor.messages[e.reply]) throw new Refused(`undeclared reply ${e.reply}`);
	}
	const send: Delivery[] = (r.send ?? []).map((o) => {
		const kind = o.kind ?? s.kind;
		const payload = parseMessage(kind, o.type, o.payload);
		return { kind, key: o.key ?? s.key, type: o.type, payload, delay_s: o.delay_s ?? 0 };
	});
	const data = r.data === undefined ? s.data : r.data;
	return { state: to, data, effects, send, say: r.say ?? null };
}
