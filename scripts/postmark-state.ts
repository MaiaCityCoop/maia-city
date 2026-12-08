// I-147: Postmark as code. Everything Maia City's Postmark servers should hold, in one place;
// scripts/postmark-sync.ts makes each environment's server (and, for live, the sending domain and
// the Hetzner DNS) match it and reports drift. Nothing is set by hand in Postmark's UI (Samuel,
// 2026-12-08); only the account's approval is a person's. CI never creates a server: each
// environment's server is the one its own POSTMARK_MAIL_KEY belongs to (next: the sandbox server,
// live: the production server).
import { LIVE_API_URL, NEXT_API_URL } from '../api/urls';
import type { DnsRecord } from './hetzner-dns';

export const ZONE = 'maia.city';
export type Env = 'live' | 'next';

/** Each environment's API. */
export const apiUrl = (env: Env) => (env === 'live' ? LIVE_API_URL : NEXT_API_URL);

/** Where each environment's server sends its events: its own API. */
export const hookUrl = (env: Env) => `${apiUrl(env)}/webhooks/postmark`;

/** Every event of a sending stream. */
const TRIGGERS = {
	Open: { Enabled: true, PostFirstOpenOnly: false },
	Click: { Enabled: true },
	Delivery: { Enabled: true },
	Bounce: { Enabled: true, IncludeContent: false },
	SpamComplaint: { Enabled: true, IncludeContent: false },
	SubscriptionChange: { Enabled: true }
};

/**
 * I-164: maia.city's DMARC policy. Without a _dmarc record iCloud accepted level-2 codes (Postmark
 * 'Delivery') and kept them out of the inbox. p=none while the aggregate reports (to dmarc@, the
 * inbound stream, so the mail inbox) are read; p=quarantine once they are clean. Relaxed alignment:
 * DKIM signs as maia.city and the Return-Path is pm-bounces.maia.city.
 */
export const DMARC = `v=DMARC1; p=none; rua=mailto:dmarc@${ZONE}; adkim=r; aspf=r`;

export function wanted(env: Env) {
	const inbound = env === 'live';
	return {
		/** No tracking pixels and no rewritten links: we do not watch who reads. */
		server: {
			trackOpens: false,
			trackLinks: 'None',
			inboundDomain: inbound ? ZONE : '',
			inboundHookUrl: inbound ? `${hookUrl(env)}/inbound` : ''
		},
		/** Postmark makes 'outbound' and 'inbound' with every server; we name them. */
		streams: [
			{ id: 'outbound', name: 'Transactional' },
			{ id: 'inbound', name: 'Inbound' }
		],
		webhooks: [{ stream: 'outbound', url: hookUrl(env), triggers: TRIGGERS }],
		/** The sending domain and its DNS are one for both servers: the live job keeps them. */
		domain: inbound ? { name: ZONE, returnPath: `pm-bounces.${ZONE}` } : null,
		/** Inbound mail for the whole domain goes to the live server (maia.city had no MX). */
		mx: inbound ? { name: '@', priority: 10, host: 'inbound.postmarkapp.com' } : null,
		/** The domain's DMARC policy, kept with the rest of its DNS (I-164). */
		dmarc: inbound ? ({ name: '_dmarc', type: 'TXT', value: DMARC } as DnsRecord) : null
	};
}
