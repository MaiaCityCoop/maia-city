import * as z from 'zod';
import { CITIZEN_SQL, PAID_SQL } from './citizen';
import { defineOp, OpError } from './registry';

export const memberOps = [
	defineOp({
		name: 'members.list',
		kind: 'query',
		role: 'admin',
		description:
			"Accounts that used this environment, with their live role and this environment's override, whether they are a citizen, and paid_incomplete: paying without having finished the onboarding, which is not citizenship (I-159).",
		input: z.object({}),
		run: async (ctx) => ({
			env: ctx.env,
			isAccountSystem: ctx.isAccountSystem,
			members: await ctx.db.query(
				`SELECT member.user_id AS id, name, live_role, role AS override,
				        coalesce(role, live_role) AS role, last_seen,
				        coalesce(${CITIZEN_SQL('c')}, false) AS citizen,
				        coalesce(${PAID_SQL('c')} AND NOT c.onboarded, false) AS paid_incomplete
				   FROM member LEFT JOIN billing_citizen c ON c.user_id = member.user_id
				   ORDER BY last_seen DESC LIMIT 200`
			)
		})
	}),
	defineOp({
		name: 'members.set_role',
		kind: 'mutation',
		role: 'admin',
		description:
			"On live: set an account's live role (the default everywhere). Elsewhere: override it in this environment; null = inherit.",
		input: z.object({ id: z.string().min(1), role: z.enum(['admin', 'traveler']).nullable() }),
		run: async (ctx, { id, role }) => {
			if (id === ctx.user.id) throw new OpError(400, 'cannot_change_own_role');
			if (ctx.isAccountSystem) {
				if (!role) throw new OpError(400, 'live_role_required');
				await ctx.db.query('UPDATE account_role SET role = $2 WHERE user_id = $1', [id, role]);
				await ctx.db.query('UPDATE member SET live_role = $2, role = NULL WHERE user_id = $1', [
					id,
					role
				]);
			} else {
				await ctx.db.query('UPDATE member SET role = $2 WHERE user_id = $1', [id, role]);
			}
			return { ok: true };
		}
	})
];
