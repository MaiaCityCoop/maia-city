// I-128: publishing through Zernio (REST API v1, https://zernio.com/api/v1, Bearer key). Behind one
// seam, like the forge: on live, where ZERNIO_API_KEY is set, the real client; everywhere else a
// fake that keeps its posts in memory and never touches the network, so next, tests and local use
// cannot publish. Zernio does the timed publishing; our database keeps draft, approval and the
// planned time. Pure apart from fetch, so the mapping and the signature check are tested directly.
import { createHmac, timingSafeEqual } from 'node:crypto';
import { config } from './config';

/** Zernio's status of a post, and of one platform target in it (OpenAPI Post, PlatformTarget). */
export type ZernioStatus =
	| 'draft'
	| 'pending_approval'
	| 'scheduled'
	| 'publishing'
	| 'published'
	| 'partial'
	| 'failed'
	| 'cancelled';

/** What a publish, a reschedule or a read tells us about one post on one platform. */
export type Publication = {
	externalId: string;
	status: ZernioStatus;
	url: string | null;
	error: string | null;
};

export type PublishInput = {
	/** Our post id: the Idempotency-Key and Zernio's externalId, so a retry never posts twice. */
	key: string;
	text: string;
	/** Zernio's platform name (twitter, youtube, ...). */
	platform: string;
	accountId: string;
	/** ISO time with an offset; null publishes now. */
	scheduledFor: string | null;
	timezone: string;
};

export type Publisher = {
	/** Whether this one really publishes (live), or is the fake. */
	readonly real: boolean;
	/** Connected accounts: a second platform is used by connecting it in Zernio, nothing else. */
	accounts(): Promise<{ id: string; platform: string; active: boolean }[]>;
	publish(p: PublishInput): Promise<Publication>;
	reschedule(externalId: string, scheduledFor: string, timezone: string): Promise<Publication>;
	cancel(externalId: string): Promise<void>;
	read(externalId: string): Promise<Publication>;
};

/** Our destination name to Zernio's platform name; a new one is a line here and a connection. */
export const ZERNIO_PLATFORM: Record<string, string> = {
	x: 'twitter',
	youtube: 'youtube',
	threads: 'threads',
	bluesky: 'bluesky',
	linkedin: 'linkedin',
	instagram: 'instagram',
	facebook: 'facebook',
	tiktok: 'tiktok'
};

type Target = {
	platform?: string;
	status?: string;
	platformPostUrl?: string;
	publishedUrl?: string;
	errorMessage?: string;
};
export type ZernioPost = { _id?: string; id?: string; status?: string; platforms?: Target[] };

/** One post (one platform target) as a Publication: the target's state wins over the post's. */
export function publicationOf(post: ZernioPost): Publication {
	const t = post.platforms?.[0] ?? {};
	const targetStatus: Record<string, ZernioStatus> = {
		published: 'published',
		failed: 'failed',
		cancelled: 'cancelled',
		processing: 'publishing',
		uploading: 'publishing'
	};
	const status = targetStatus[t.status ?? ''] ?? ((post.status ?? 'scheduled') as ZernioStatus);
	return {
		externalId: String(post._id ?? post.id ?? ''),
		status,
		url: t.platformPostUrl || t.publishedUrl || null,
		error: status === 'failed' ? (t.errorMessage ?? 'failed') : null
	};
}

/** Zernio's status as our post state; null for one that changes nothing here. */
export function stateOf(
	status: ZernioStatus
): 'scheduled' | 'publishing' | 'posted' | 'failed' | 'approved' | null {
	const map: Partial<
		Record<ZernioStatus, 'scheduled' | 'publishing' | 'posted' | 'failed' | 'approved'>
	> = {
		scheduled: 'scheduled',
		publishing: 'publishing',
		published: 'posted',
		partial: 'failed',
		failed: 'failed',
		// Cancelled at Zernio: the post is still approved here and can be published again.
		cancelled: 'approved'
	};
	return map[status] ?? null;
}

/**
 * The webhook's X-Zernio-Signature: HMAC-SHA256 of the raw body with our secret. Zernio's docs do
 * not say how it is encoded, so hex and base64 (with or without a 'sha256=' prefix) are both
 * accepted; the comparison is constant-time. No secret, no header: never valid.
 */
export function verifySignature(secret: string, rawBody: string, header: string | null): boolean {
	if (!secret || !header) return false;
	const given = header.trim().replace(/^sha256=/i, '');
	const mac = createHmac('sha256', secret).update(rawBody).digest();
	for (const want of [mac.toString('hex'), mac.toString('base64')]) {
		const a = Buffer.from(given);
		const b = Buffer.from(want);
		if (a.length === b.length && timingSafeEqual(a, b)) return true;
	}
	return false;
}

/** The real client: Zernio's REST API with the live key. */
export function zernioPublisher(apiKey: string, base = config.zernio.baseUrl): Publisher {
	const call = async <T>(path: string, init: RequestInit = {}, key?: string): Promise<T> => {
		const res = await fetch(`${base}${path}`, {
			...init,
			headers: {
				authorization: `Bearer ${apiKey}`,
				'content-type': 'application/json',
				...(key ? { 'Idempotency-Key': key } : {})
			}
		});
		if (!res.ok) throw new Error(`zernio ${init.method ?? 'GET'} ${path}: ${res.status}`);
		return (res.status === 204 ? {} : await res.json()) as T;
	};
	return {
		real: true,
		accounts: async () => {
			const r = await call<{ accounts?: { _id: string; platform: string; isActive?: boolean }[] }>(
				'/accounts'
			);
			return (r.accounts ?? []).map((a) => ({
				id: a._id,
				platform: a.platform,
				active: a.isActive !== false
			}));
		},
		publish: async (p) => {
			const body = {
				content: p.text,
				platforms: [{ platform: p.platform, accountId: p.accountId }],
				externalId: p.key,
				timezone: p.timezone,
				...(p.scheduledFor ? { scheduledFor: p.scheduledFor } : { publishNow: true })
			};
			const r = await call<{ post: ZernioPost }>(
				'/posts',
				{ method: 'POST', body: JSON.stringify(body) },
				p.key
			);
			return publicationOf(r.post);
		},
		reschedule: async (id, scheduledFor, timezone) => {
			const r = await call<{ post: ZernioPost }>(`/posts/${encodeURIComponent(id)}`, {
				method: 'PUT',
				body: JSON.stringify({ scheduledFor, timezone })
			});
			return publicationOf(r.post);
		},
		cancel: async (id) => {
			await call(`/posts/${encodeURIComponent(id)}`, { method: 'DELETE' });
		},
		read: async (id) =>
			publicationOf((await call<{ post: ZernioPost }>(`/posts/${encodeURIComponent(id)}`)).post)
	};
}

/** The fake: posts live in memory, nothing leaves the process. One X account is connected. */
export function fakePublisher(): Publisher & { posts: Map<string, Publication & PublishInput> } {
	const posts = new Map<string, Publication & PublishInput>();
	const byKey = new Map<string, string>();
	const get = (id: string) => {
		const p = posts.get(id);
		if (!p) throw new Error(`zernio GET /posts/${id}: 404`);
		return p;
	};
	const view = ({ externalId, status, url, error }: Publication): Publication => ({
		externalId,
		status,
		url,
		error
	});
	return {
		real: false,
		posts,
		accounts: async () => [{ id: 'fake-x-account', platform: 'twitter', active: true }],
		publish: async (p) => {
			// Same key, same post: a retry never makes a second one (Zernio's Idempotency-Key).
			const known = byKey.get(p.key);
			if (known) return view(get(known));
			const externalId = `fake-${crypto.randomUUID()}`;
			const now = !p.scheduledFor;
			const post = {
				...p,
				externalId,
				status: (now ? 'published' : 'scheduled') as ZernioStatus,
				url: now ? `https://example.invalid/${p.platform}/${externalId}` : null,
				error: null
			};
			posts.set(externalId, post);
			byKey.set(p.key, externalId);
			return view(post);
		},
		reschedule: async (id, scheduledFor, timezone) => {
			const p = get(id);
			Object.assign(p, { scheduledFor, timezone, status: 'scheduled' });
			return view(p);
		},
		cancel: async (id) => {
			get(id).status = 'cancelled';
		},
		read: async (id) => view(get(id))
	};
}

let installed: Publisher | null = null;

/** Tests (and only tests) install a publisher. */
export function setPublisher(p: Publisher | null) {
	installed = p;
}

/** The real client where the live key is set; everywhere else the fake. */
export function getPublisher(): Publisher {
	if (installed) return installed;
	installed = config.zernio.apiKey ? zernioPublisher(config.zernio.apiKey) : fakePublisher();
	return installed;
}
