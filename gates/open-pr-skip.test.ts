// I-36: a worker never claims a delegated intent that already has an open PR. Seen on I-26:
// released for PR #118, then re-claimed eleven seconds later by the same worker session.
import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';

import { boardOf } from '../mods/maia/hooks/board';

const intent = (id: string, more: Record<string, unknown>) => ({
	id,
	name: id,
	title: id,
	description: '',
	state: 'working',
	claim_agent: null,
	delegate_to: 'claude',
	...more
});

test('a delegated intent with a PR is not offered to workers; one without is', () => {
	const b = boardOf([
		intent('I-26', { pr_number: 118 }),
		intent('I-36', { state: 'idea', pr_number: null }),
		intent('I-40', {})
	]);
	expect(b.delegated.map((i) => i.id)).toEqual(['I-36', 'I-40']);
});

test('an intent with a PR is not ready to Take either; claimed ones stay out', () => {
	const b = boardOf([
		intent('I-1', { state: 'defined', delegate_to: null, pr_number: 99 }),
		intent('I-2', { state: 'defined', delegate_to: null }),
		intent('I-3', { claim_agent: 'Claude Code' })
	]);
	expect(b.ready.map((i) => i.id)).toEqual(['I-2']);
	expect(b.delegated).toEqual([]);
});

test('the mod uses it: refresh builds the board with boardOf', () => {
	const src = readFileSync(new URL('../mods/maia/hooks/register.tsx', import.meta.url), 'utf8');
	expect(src).toMatch(/from '\.\/board'/);
	expect(src).toMatch(/async function refresh\([\s\S]{0,400}boardOf\(/);
});
