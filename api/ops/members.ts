import * as z from 'zod';
import { inviteValid, levelOf } from '../onboarding/levels';
import { CITIZEN_SQL, PAID_SQL } from './citizen';
import { defineOp, OpError, type OpContext } from './registry';
import { may, roleGroups } from '../access';
import { offsetOf, paged, PAGING } from './page';
import { getAdapters } from '../adapters';

type Role = 'admin' | 'traveler';

/**
 * I-165: the one place live (the account system) and the other environments differ here. On live
 * every account comes from live's "user" and account_role, so a person who never called this API is
 * listed too, and a role change is the account's live role; elsewhere the people who used this
 * environment (member), whose role here is an override. Emails are verified ones only.
 */
const SEAM = {
	accounts: {
		people: `SELECT u.id, u.name, CASE WHEN u."emailVerified" THEN lower(u.email) END AS email,
		                coalesce(r.role, 'traveler') AS live_role, NULL::text AS override, m.last_seen
		           FROM "user" u LEFT JOIN account_role r ON r.user_id = u.id
		           LEFT JOIN member m ON m.user_id = u.id`,
		role: `SELECT r.role AS role, r.role AS live_role FROM account_role r WHERE r.user_id = $1`,
		admins: `SELECT count(*)::int AS n FROM account_role WHERE role = 'admin' AND user_id <> $1`,
		inherit: false,
		async write(ctx: OpContext, id: string, role: Role | null) {
			await ctx.db.query('UPDATE account_role SET role = $2 WHERE user_id = $1', [id, role]);
			await ctx.db.query('UPDATE member SET live_role = $2, role = NULL WHERE user_id = $1', [
				id,
				role
			]);
		}
	},
	env: {
		people: `SELECT user_id AS id, name, email, live_role, role AS override, last_seen FROM member`,
		role: `SELECT coalesce(role, live_role) AS role, live_role FROM member WHERE user_id = $1`,
		admins: `SELECT count(*)::int AS n FROM member
		          WHERE coalesce(role, live_role) = 'admin' AND user_id <> $1`,
		inherit: true,
		async write(ctx: OpContext, id: string, role: Role | null) {
			await ctx.db.query('UPDATE member SET role = $2 WHERE user_id = $1', [id, role]);
		}
	}
};
const side = (ctx: OpContext) => (ctx.isAccountSystem ? 'accounts' : 'env');
const seam = (ctx: OpContext) => SEAM[side(ctx)];

/** A person's verified email, so they can be invited by their user id (onboarding.invite). */
export async function emailOf(ctx: OpContext, id: string): Promise<string | null> {
	const [row] = await ctx.db.query<{ email: string | null }>(
		`SELECT email FROM (${SEAM[side(ctx)].people}) p WHERE p.id = $1`,
		[id]
	);
	return row?.email ?? null;
}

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

/**
 * I-177: whether the asker may invite this member now, said by the server so the page only shows
 * it: 'ready', 'no_email' (the invite needs their verified email), or null (a citizen, already
 * invited, in a village, or yourself without onboarding.invite.self).
 */
function inviteFor(
	ctx: OpContext,
	r: { id: string; email: string | null; citizen: boolean },
	stage: string
) {
	if (r.citizen || stage === 'invited' || stage === 'villager') return null;
	if (r.id === ctx.user.id && !may(ctx.user, 'onboarding.invite.self')) return null;
	return r.email ? 'ready' : 'no_email';
}

/**
 * I-236: whether this account is the last admin on the account system (live), by the same queries
 * members.set_role uses for last_admin. The account system refuses to delete it (api/auth.ts).
 */
export async function isLastAdmin(userId: string): Promise<boolean> {
	const { db } = getAdapters();
	const [me] = await db.query<{ role: Role | null }>(SEAM.accounts.role, [userId]);
	if (!roleGroups(me?.role).includes('admin')) return false;
	const [others] = await db.query<{ n: number }>(SEAM.accounts.admins, [userId]);
	return !others?.n;
}

export const memberOps = [
	defineOp({
		name: 'members.list',
		kind: 'query',
		description:
			"Every account (on live, the account system: all of live's accounts; elsewhere the people who used this environment) with its live role and this environment's override, its onboarding stage (traveler, verified, invited with invite_expires_at, citizen, villager), whether it is a citizen, paid_incomplete: paying without having finished the onboarding, which is not citizenship (I-159, I-165), and invite: whether you may invite them now ('ready', 'no_email': they need a verified email first, or null) (I-177)." +
			PAGING(500),
		input: z.object(paged(500, 500)),
		run: async (ctx, i) => {
			const rows = await ctx.db.query<Row>(
				`WITH people AS (${SEAM[side(ctx)].people})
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
				  ORDER BY p.last_seen DESC NULLS LAST, p.name, p.id LIMIT $1 OFFSET $2`,
				[i.limit, offsetOf(i.cursor)]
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
						stage,
						invite: inviteFor(ctx, r, stage)
					};
				})
			};
		}
	}),
	defineOp({
		name: 'members.set_role',
		kind: 'mutation',
		description:
			"On live: set an account's live role (the default everywhere). Elsewhere: override it in this environment; null = inherit. Refused (last_admin) when it would leave no admin, whoever asks; every change is kept in member_audit (I-165).",
		input: z.object({ id: z.string().min(1), role: z.enum(['admin', 'traveler']).nullable() }),
		run: async (ctx, { id, role }) => {
			if (id === ctx.user.id) throw new OpError(400, 'cannot_change_own_role');
			const here = seam(ctx);
			if (!here.inherit && !role) throw new OpError(400, 'live_role_required');
			const [now] = await ctx.db.query<{ role: Role | null; live_role: Role | null }>(here.role, [
				id
			]);
			const [others] = await ctx.db.query<{ n: number }>(here.admins, [id]);
			const after = role ?? now?.live_role ?? 'traveler';
			// The last admin is the last person in the admin group, whatever the role is called.
			const admin = (r?: Role | null) => roleGroups(r).includes('admin');
			if (admin(now?.role) && !admin(after) && !others?.n) throw new OpError(400, 'last_admin');
			await here.write(ctx, id, role);
			await audit(ctx, 'role', id, { from: now?.role ?? null, to: after, set: role });
			return { ok: true };
		}
	})
];
