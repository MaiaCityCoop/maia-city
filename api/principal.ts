// I-308: who acts for a door from outside (a webhook, a scheduled job, a public read, the account
// system, the gate runner): no person, no role, in no group (api/access), so granted nothing. The one
// way to build such a principal; no route or op writes a User by hand.
import type { System, User } from './identity';

const SYSTEM: System = 'system';

export const systemPrincipal = (id: string, name: string, agent = false): User => ({
	id,
	name,
	role: SYSTEM,
	liveRole: SYSTEM,
	agent
});
