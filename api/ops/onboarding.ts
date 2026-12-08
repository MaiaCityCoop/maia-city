// I-146 Onboarding: where a person stands (levelOf), invites and the village. A passkey makes a
// traveler (level 1); a verified email from live's token is level 2; level 3 is invite only, from
// a citizen or an admin, and is redeemed through billing.checkout within 24 h; a citizen joins a
// village (a mock with one village). Inviting is an op, so agents invite through MCP; the UI has
// buttons only.
import * as z from 'zod';
import { config } from '../config';
import { sendMail } from '../mail';
import { inviteValid, levelOf } from '../onboarding/levels';
import { CITIZEN_SQL } from './citizen';
import { audit } from './members';
import { defineOp, OpError, type OpContext } from './registry';

type Invite = { id: string; inviter_id: string; inviter: string | null; expires_at: string | Date };

const iso = (t: string | Date) => (t instanceof Date ? t.toISOString() : t);

/** The caller's newest invite, valid or not: by their user id or their verified email. */
export async function latestInvite(ctx: OpContext): Promise<Invite | null> {
	const [row] = await ctx.db.query<Invite>(
		`SELECT i.id, i.inviter_id, m.name AS inviter, i.expires_at FROM onboarding_invite i
		 LEFT JOIN member m ON m.user_id = i.inviter_id
		 WHERE i.invitee_user_id = $1 OR ($2::text IS NOT NULL AND lower(i.invitee_email) = $2)
		 ORDER BY i.expires_at DESC LIMIT 1`,
		[ctx.user.id, ctx.user.email ?? null]
	);
	return row ?? null;
}

/** For billing.checkout: a verified email and an invite that still holds, or the reason why not. */
export async function requireRedeemable(
	ctx: OpContext
): Promise<{ email: string; invite: string }> {
	if (!ctx.user.email) throw new OpError(400, 'email_required');
	const invite = await latestInvite(ctx);
	if (!invite) throw new OpError(400, 'no_invite');
	if (!inviteValid(invite, new Date())) throw new OpError(400, 'invite_expired');
	return { email: ctx.user.email, invite: invite.id };
}

/** I-159: the one citizen rule (api/ops/citizen.ts). */
async function isCitizen(ctx: OpContext, userId: string) {
	const rows = await ctx.db.query(
		`SELECT 1 FROM billing_citizen c WHERE c.user_id = $1 AND ${CITIZEN_SQL('c')}`,
		[userId]
	);
	return rows.length > 0;
}

/**
 * Keeps the verified email the token carries, so the person can be invited by user id, and sends
 * this environment's level 2 mail the first time it sees it (once: level2_mailed_at).
 */
async function remember(ctx: OpContext) {
	if (!ctx.user.email) return;
	await ctx.db.query(
		`INSERT INTO member (user_id, name, live_role, email) VALUES ($1, $2, $3, $4)
		 ON CONFLICT (user_id) DO UPDATE SET email = excluded.email`,
		[ctx.user.id, ctx.user.name, ctx.user.liveRole, ctx.user.email]
	);
	const first = await ctx.db.query(
		`UPDATE member SET level2_mailed_at = now()
		 WHERE user_id = $1 AND level2_mailed_at IS NULL RETURNING user_id`,
		[ctx.user.id]
	);
	if (first.length)
		await sendMail(ctx.user.email, 'level-2', { name: ctx.user.name }, { userId: ctx.user.id });
}

async function status(ctx: OpContext) {
	await remember(ctx);
	const [invite, citizen, villages, joined] = await Promise.all([
		latestInvite(ctx),
		isCitizen(ctx, ctx.user.id),
		ctx.db.query<{ id: string; name: string }>(`SELECT id, name FROM village ORDER BY name`),
		ctx.db.query<{ id: string; name: string }>(
			`SELECT v.id, v.name FROM village_member m JOIN village v ON v.id = m.village_id
			 WHERE m.user_id = $1`,
			[ctx.user.id]
		)
	]);
	const village = joined[0] ?? null;
	const state = levelOf(
		{ emailVerified: !!ctx.user.email, invite, citizen, village: village?.id ?? null },
		new Date()
	);
	return {
		...state,
		email: ctx.user.email ?? null,
		citizen,
		invite: invite && {
			by: invite.inviter ?? 'a citizen',
			expires_at: iso(invite.expires_at),
			valid: inviteValid(invite, new Date())
		},
		village,
		villages
	};
}

const self = { role: 'traveler' } as const;

export const onboardingOps = [
	defineOp({
		...self,
		name: 'onboarding.status',
		kind: 'query',
		mcp: true,
		description:
			'Where you stand in Maia City (I-146): level 1 traveler (passkey), level 2 (verified email), level 3 invited (an invite younger than 24 h), citizen, villager; what comes next, your invite and the villages.',
		input: z.object({}),
		run: (ctx) => status(ctx)
	}),
	defineOp({
		...self,
		name: 'onboarding.invite',
		kind: 'mutation',
		mcp: true,
		description:
			'Invite a person to level 3 (citizens and admins only, never yourself: not_yourself): by their user id or their email. They get a mail and have 24 hours to become a citizen through the checkout.',
		input: z
			.object({ user: z.string().min(1).max(200).optional(), email: z.email().max(320).optional() })
			.refine((i) => !!i.user !== !!i.email, 'give user or email'),
		run: async (ctx, i) => {
			if (ctx.user.role !== 'admin' && !(await isCitizen(ctx, ctx.user.id)))
				throw new OpError(403, 'not_allowed');
			// I-159: admins go through the same onboarding; nobody invites themselves.
			const own = ctx.user.email?.toLowerCase();
			if (i.user === ctx.user.id || (own && i.email?.toLowerCase() === own))
				throw new OpError(400, 'not_yourself');
			let to = i.email?.toLowerCase() ?? null;
			if (i.user) {
				// I-165: on live an account may never have called this API; its verified email is live's.
				const [m] = await ctx.db.query<{ email: string | null }>(
					ctx.isAccountSystem
						? `SELECT coalesce((SELECT email FROM member WHERE user_id = $1),
						     (SELECT lower(email) FROM "user" WHERE id = $1 AND "emailVerified")) AS email`
						: `SELECT email FROM member WHERE user_id = $1`,
					[i.user]
				);
				if (!m?.email) throw new OpError(400, 'no_email');
				to = m.email;
			}
			const [row] = await ctx.db.query<{ id: string; expires_at: string | Date }>(
				`INSERT INTO onboarding_invite (inviter_id, invitee_user_id, invitee_email)
				 VALUES ($1, $2, $3) RETURNING id, expires_at`,
				[ctx.user.id, i.user ?? null, to]
			);
			const expiresAt = iso(row.expires_at);
			await sendMail(
				to!,
				'invite',
				{
					inviter: ctx.user.name,
					expiresAt: `${expiresAt.slice(0, 16).replace('T', ' ')} UTC`,
					url: `${config.siteOrigin}/?v=journey`
				},
				{ userId: i.user ?? null }
			);
			await audit(ctx, 'invite', i.user ?? to!, { email: to, expires_at: expiresAt });
			return { id: row.id, expires_at: expiresAt };
		}
	}),
	defineOp({
		...self,
		name: 'village.join',
		kind: 'mutation',
		mcp: true,
		description: 'Join a village (citizens only; one mock village for now).',
		input: z.object({ village: z.string().min(1).max(100) }),
		run: async (ctx, i) => {
			if (!(await isCitizen(ctx, ctx.user.id))) throw new OpError(403, 'not_citizen');
			const [v] = await ctx.db.query(`SELECT id FROM village WHERE id = $1`, [i.village]);
			if (!v) throw new OpError(404, 'not_found');
			await ctx.db.query(
				`INSERT INTO village_member (user_id, village_id) VALUES ($1, $2)
				 ON CONFLICT (user_id) DO UPDATE SET village_id = excluded.village_id`,
				[ctx.user.id, i.village]
			);
			return status(ctx);
		}
	})
];
