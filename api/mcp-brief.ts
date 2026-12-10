// I-279: live's MCP briefs every session from the shared brain itself, so no client needs the maia
// mod: the wake packet goes into the instructions at initialize, and a cue onto the answer of an
// intent.claim (the start of every piece of work), keyed on the claimed intent's own words. No
// prompt leaves the machine. Both run as the signed-in account through its own ops, and both are
// silent when the brain cannot be read: a briefing never fails a session.
import type { Adapters } from './adapters';
import type { User } from './identity';
import { buildInstructions } from './instructions';
import { cueText, renderWake, type CueItem, type Wake } from './brain';
import { executeOps, type OpCall } from './agent-tools';

/** As the wire carries a result: dates become ISO strings, as the renderer reads them. */
function wire(value: unknown): unknown {
	if (value instanceof Date) return value.toISOString();
	if (Array.isArray(value)) return value.map(wire);
	if (value && typeof value === 'object')
		return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, wire(v)]));
	return value;
}

async function first<T>(user: User, call: OpCall): Promise<T | null> {
	// A brain that cannot be read leaves the session unbriefed: a briefing never fails a session.
	const r = await executeOps(user, [call]).catch(() => null);
	const one = r?.results[0];
	return one?.ok ? (wire(one.result ?? null) as T) : null;
}

/**
 * What a session is told on connect, and what rules.get answers for a client that drops it
 * (I-214): live's rules, then the wake packet for the project.
 */
export async function connectText(
	adapters: Adapters,
	user: User,
	project: string
): Promise<string> {
	const parts = [await buildInstructions(adapters, user), await wakeBlock(user, project)];
	return parts.filter(Boolean).join('\n\n');
}

/** The wake packet for a new MCP session; null when the brain holds or allows nothing. */
export async function wakeBlock(user: User, project: string): Promise<string | null> {
	const w = await first<Wake>(user, { op: 'brain.wake', input: { project } });
	try {
		return renderWake(w, project);
	} catch {
		return null; // a packet that cannot be rendered leaves the session unbriefed, never broken
	}
}

type Ran = { ok: boolean; result?: unknown };

/** The intent a result hands its session to work on: a claim's answer carries its brief. */
function claimedIntent(r: Ran): string | null {
	const brief = r.ok ? (r.result as { brief?: { id?: unknown } } | null)?.brief : undefined;
	return typeof brief?.id === 'string' ? brief.id : null;
}

/** A cue for each intent this execute call claimed (a brief in its answer); empty otherwise. */
export async function claimCues(user: User, project: string, results: Ran[]): Promise<string[]> {
	const cues: string[] = [];
	for (const intent of results.map(claimedIntent)) {
		if (!intent) continue;
		const about = await first<{ title?: string; description?: string }>(user, {
			op: 'intent.get',
			input: { intent },
			fields: ['title', 'description']
		});
		const prompt = [about?.title, about?.description].filter(Boolean).join('. ').slice(0, 4096);
		if (!prompt) continue;
		const got = await first<{ items?: CueItem[] }>(user, {
			op: 'brain.cue',
			input: { project, prompt }
		});
		const text = cueText(got?.items ?? [], project);
		if (text) cues.push(text);
	}
	return cues;
}
