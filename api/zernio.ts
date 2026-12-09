// I-128: publishing through Zernio (REST API v2, https://api.zernio.com/v2, Bearer key). Behind one
// seam, like the forge: on live, where ZERNIO_API_KEY is set, the real client; everywhere else a
// fake that keeps its posts in memory and never touches the network, so next, tests and local use
// cannot publish. Zernio does the timed publishing; our database keeps draft, approval and the
// planned time. Pure apart from fetch, so the mapping and the signature check are tested directly.
import { createHmac, timingSafeEqual } from 'node:crypto';
import { config } from './config';
import { credential } from './services';
import { egress } from './services/transport';

/** Zernio's status of a post, and of one platform target in it (openapi-v2.json Post, *PostLeg). */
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
	/**
	 * I-169: the caption track YouTube holds for a video of a connected channel, or null when
	 * there is none or the video is not that channel's (v2 VideoTranscript).
	 */
	captions(accountId: string, videoId: string): Promise<Captions | null>;
};

/** v2 VideoTranscript, the fields we keep (cues in seconds). */
export type Captions = {
	text: string;
	language: string;
	cues?: { start: number; end: number; text: string }[];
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

/** One platform target (a v2 post leg; webhooks name the URL publishedUrl and the error a string). */
type Target = {
	platform?: string;
	status?: string;
	platformPostUrl?: string | null;
	publishedUrl?: string | null;
	error?: string | { message?: string } | null;
};
export type ZernioPost = { id?: string; status?: string; platforms?: Target[] };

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
	const error = typeof t.error === 'string' ? t.error : t.error?.message;
	return {
		externalId: String(post.id ?? ''),
		status,
		url: t.platformPostUrl || t.publishedUrl || null,
		error: status === 'failed' ? error || 'failed' : null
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
 * The webhook's X-Zernio-Signature: the lowercase hex HMAC-SHA256 of the raw body with our secret
 * (docs.zernio.com/webhooks, Signatures), compared in constant time. No secret, no header: never
 * valid.
 */
export function verifySignature(secret: string, rawBody: string, header: string | null): boolean {
	if (!secret || !header) return false;
	const a = Buffer.from(header.trim());
	const b = Buffer.from(createHmac('sha256', secret).update(rawBody).digest('hex'));
	return a.length === b.length && timingSafeEqual(a, b);
}

/** The real client: Zernio's REST API v2 with the live key. */
export function zernioPublisher(apiKey: string, base = config.zernio.baseUrl): Publisher {
	const call = async <T>(path: string, init: RequestInit = {}, key?: string): Promise<T> => {
		const res = await egress('zernio', `${base}${path}`, {
			...init,
			headers: {
				authorization: `Bearer ${apiKey}`,
				'content-type': 'application/json',
				...(key ? { 'Idempotency-Key': key } : {})
			}
		});
		if (!res.ok) {
			// v2's one error body: { error: { code, message, requestId } }; the code is what we keep.
			const body = (await res.json().catch(() => null)) as { error?: { code?: string } } | null;
			const code = body?.error?.code ?? '';
			throw new Error(`zernio ${init.method ?? 'GET'} ${path}: ${res.status} ${code}`.trim());
		}
		return (res.status === 204 ? {} : await res.json()) as T;
	};
	return {
		real: true,
		accounts: async () => {
			const r = await call<{ data?: { id: string; platform: string; status?: string }[] }>(
				'/accounts?limit=100'
			);
			return (r.data ?? []).map((a) => ({
				id: a.id,
				platform: a.platform,
				active: a.status === 'connected'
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
			// v2 requires the Idempotency-Key: a retry with the same key and body replays the first answer.
			const r = await call<ZernioPost>(
				'/posts',
				{ method: 'POST', body: JSON.stringify(body) },
				p.key
			);
			return publicationOf(r);
		},
		reschedule: async (id, scheduledFor, timezone) =>
			publicationOf(
				await call<ZernioPost>(`/posts/${encodeURIComponent(id)}`, {
					method: 'PATCH',
					body: JSON.stringify({ scheduledFor, timezone })
				})
			),
		cancel: async (id) => {
			await call(`/posts/${encodeURIComponent(id)}`, { method: 'DELETE' });
		},
		read: async (id) => publicationOf(await call<ZernioPost>(`/posts/${encodeURIComponent(id)}`)),
		captions: async (accountId, videoId) => {
			const path = `/accounts/${encodeURIComponent(accountId)}/youtube-videos/${encodeURIComponent(videoId)}/captions?format=json`;
			// Not this channel's video, no track, or no access: no captions, not an error.
			const r = await call<Captions>(path).catch(() => null);
			return r?.text ? { text: r.text, language: r.language, cues: r.cues } : null;
		}
	};
}

/** The fake: posts live in memory, nothing leaves the process. One X account is connected. */
export function fakePublisher(): Publisher & {
	posts: Map<string, Publication & PublishInput>;
	tracks: Map<string, Captions>;
} {
	const posts = new Map<string, Publication & PublishInput>();
	/** Caption tracks by video id, as tests set them. */
	const tracks = new Map<string, Captions>();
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
		tracks,
		captions: async (_accountId, videoId) => tracks.get(videoId) ?? null,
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
	const key = credential('zernio');
	installed = key ? zernioPublisher(key) : fakePublisher();
	return installed;
}
