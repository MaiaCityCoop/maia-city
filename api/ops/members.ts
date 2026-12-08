import * as z from 'zod';
import { inviteValid, levelOf } from '../onboarding/levels';
import { CITIZEN_SQL, PAID_SQL } from './citizen';
import { defineOp, OpError, type OpContext } from './registry';

type Role = 'admin' | 'traveler';

/**
 * I-165: who the page lists. On live (the account system) every account, from live's "user" and
 * account_role, so a person who never called this API is listed too; elsewhere the people who used
 * this environment (member), with its override. The email is a verified one only, as identity.ts
 * keeps it.
 */
const PEOPLE = {
	accounts: `SELECT u.id, u.name, CASE WHEN u."emailVerified" THEN lower(u.email) END AS email,
	                  coalesce(r.role, 'traveler') AS live_role, NULL::text AS override, m.last_seen
	             FROM "user" u LEFT JOIN account_role r ON r.user_id = u.id
	             LEFT JOIN member m ON m.user_id = u.id`,
	env: `SELECT user_id AS id, name, email, live_role, role AS override, last_seen FROM member`
};

type Row = {
	id: string;
	name: string;
	email: string | null;
	live_role: Role;
	override: Role | null;
	role: Role;
	last_seen: string | Date | null;
	citizen: boolean;
	paid_incomplete: boolean;
	invite_expires_at: string | Date | null;
	village: string | null;
};

const iso = (t: string | Date | null) => (t instanceof Date ? t.toISOString() : t);

/** I-165: every change made on the Members page, kept as who, what, to whom and when. */
export async function audit(
	ctx: OpContext,
	action: 'invite' | 'role',
	target: string,
	detail: Record<string, unknown>
) {
	await ctx.db.query(
		`INSERT INTO member_audit (actor_id, actor_name, action, target_id, detail)
		 VALUES ($1, $2, $3, $4, $5)`,
		[ctx.user.id, ctx.user.name, action, target, JSON.stringify(detail)]
	);
}

/** A person's role here now, and how many admins there are besides them. */
async function admins(ctx: OpContext, id: string) {
	const [row] = await ctx.db.query<{ role: Role | null; live_role: Role | null; others: number }>(
		ctx.isAccountSystem
			? `SELECT (SELECT role FROM account_role WHERE user_id = $1) AS role,
			          (SELECT role FROM account_role WHERE user_id = $1) AS live_role,
			          (SELECT count(*)::int FROM account_role WHERE role = 'admin' AND user_id <> $1) AS others`
			: `SELECT (SELECT coalesce(role, live_role) FROM member WHERE user_id = $1) AS role,
			          (SELECT live_role FROM member WHERE user_id = $1) AS live_role,
			          (SELECT count(*)::int FROM member
			            WHERE coalesce(role, live_role) = 'admin' AND user_id <> $1) AS others`,
		[id]
	);
	return row;
}

export const memberOps = [
	defineOp({
		name: 'members.list',
		kind: 'query',
		role: 'admin',
		description:
			"Every account (on live, the account system: all of live's accounts; elsewhere the people who used this environment) with its live role and this environment's override, its onboarding stage (traveler, verified, invited with invite_expires_at, citizen, villager), whether it is a citizen, and paid_incomplete: paying without having finished the onboarding, which is not citizenship (I-159, I-165).",
		input: z.object({}),
		run: async (ctx) => {
			const rows = await ctx.db.query<Row>(
				`WITH people AS (${ctx.isAccountSystem ? PEOPLE.accounts : PEOPLE.env})
				 SELECT p.id, p.name, p.email, p.live_role, p.override,
				        coalesce(p.override, p.live_role) AS role, p.last_seen,
				        coalesce(${CITIZEN_SQL('c')}, false) AS citizen,
				        coalesce(${PAID_SQL('c')} AND NOT c.onboarded, false) AS paid_incomplete,
				        i.expires_at AS invite_expires_at, v.village_id AS village
				   FROM people p
				   LEFT JOIN billing_citizen c ON c.user_id = p.id
				   LEFT JOIN LATERAL (
				     SELECT expires_at FROM onboarding_invite i
				      WHERE i.invitee_user_id = p.id
				         OR (p.email IS NOT NULL AND lower(i.invitee_email) = p.email)
				      ORDER BY expires_at DESC LIMIT 1) i ON true
				   LEFT JOIN village_member v ON v.user_id = p.id
				  ORDER BY p.last_seen DESC NULLS LAST, p.name LIMIT 500`
			);
			const now = new Date();
			return {
				env: ctx.env,
				isAccountSystem: ctx.isAccountSystem,
				members: rows.map((r) => {
					const invite = r.invite_expires_at ? { expires_at: r.invite_expires_at } : null;
					const { stage } = levelOf(
						{ emailVerified: !!r.email, invite, citizen: r.citizen, village: r.village },
						now
					);
					return {
						...r,
						last_seen: iso(r.last_seen),
						invite_expires_at: inviteValid(invite, now) ? iso(r.invite_expires_at) : null,
						stage
					};
				})
			};
		}
	}),
	defineOp({
		name: 'members.set_role',
		kind: 'mutation',
		role: 'admin',
		description:
			"On live: set an account's live role (the default everywhere). Elsewhere: override it in this environment; null = inherit. Refused (last_admin) when it would leave no admin, whoever asks; every change is kept in member_audit (I-165).",
		input: z.object({ id: z.string().min(1), role: z.enum(['admin', 'traveler']).nullable() }),
		run: async (ctx, { id, role }) => {
			if (id === ctx.user.id) throw new OpError(400, 'cannot_change_own_role');
			if (ctx.isAccountSystem && !role) throw new OpError(400, 'live_role_required');
			const now = await admins(ctx, id);
			const after = role ?? now?.live_role ?? 'traveler';
			if (now?.role === 'admin' && after !== 'admin' && !now.others)
				throw new OpError(400, 'last_admin');
			if (ctx.isAccountSystem) {
				await ctx.db.query('UPDATE account_role SET role = $2 WHERE user_id = $1', [id, role]);
				await ctx.db.query('UPDATE member SET live_role = $2, role = NULL WHERE user_id = $1', [
					id,
					role
				]);
			} else {
				await ctx.db.query('UPDATE member SET role = $2 WHERE user_id = $1', [id, role]);
			}
			await audit(ctx, 'role', id, { from: now?.role ?? null, to: after, set: role });
			return { ok: true };
		}
	})
];
