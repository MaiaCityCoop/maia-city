// I-42: avenMAIA archives ideas when the admin asks, and stops after a refusal. Seen
// 2026-12-07: "archive intent 41" was refused (intent.move not hers) and she retried the
// refused call until the 8-round limit.
import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';

import { allowedShape, firstRefused, refusedReply } from '../api/maia-policy';

const states: Record<string, string> = { 'I-41': 'idea', 'I-7': 'working' };
const stateOf = async (id: unknown) => states[String(id)];
const archive = (intent: string) => ({
	op: 'intent.move',
	input: { intent, state: 'archived' }
});

test('she may archive an idea', async () => {
	expect(await firstRefused([archive('I-41')], stateOf)).toBe(-1);
});

test('she may not archive past idea, nor make any other move', async () => {
	expect(await firstRefused([{ op: 'intent.get', input: {} }, archive('I-7')], stateOf)).toBe(1);
	expect(allowedShape({ op: 'intent.move', input: { intent: 'I-41', state: 'defined' } })).toBe(
		false
	);
	expect(allowedShape({ op: 'intent.update', input: { intent: 'I-41', goal: 'x' } })).toBe(false);
	expect(allowedShape({ op: 'intent.create', input: { title: 't', state: 'defined' } })).toBe(
		false
	);
});

test('a refusal is said in words, naming the op', () => {
	expect(refusedReply('intent.update')).toMatch(/intent\.update.*not_for_avenmaia/);
});

test('the chat uses the policy and ends its turn on a refusal instead of retrying', () => {
	const src = readFileSync(new URL('../api/ops/maia.ts', import.meta.url), 'utf8');
	expect(src).toMatch(/from '\.\.\/maia-policy'/);
	expect(src).not.toMatch(/const MAIA_OPS/);
	expect(src).toMatch(/return \{ reply: refusedReply\(/);
});
