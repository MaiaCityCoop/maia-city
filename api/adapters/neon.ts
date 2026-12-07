// live and next: Neon Postgres, Neon Realtime, Neon Object Storage.
import pg from 'pg';
import { createRealtime, rawSql } from '@neon/realtime/server';
import { S3Client, PutObjectCommand, GetObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { accountsAdapter } from './accounts';
import type { Adapters } from './types';
import { pgDatabase } from './pg';

export function neonAdapters(
	databaseUrl: string,
	bucket: string,
	isAccountSystem: boolean
): Adapters {
	const secret = process.env.NEON_REALTIME_SECRET;
	if (!secret) throw new Error('Missing required env var NEON_REALTIME_SECRET');
	const realtime = createRealtime({
		secret,
		db: new URL(databaseUrl).pathname.slice(1) || 'neondb'
	});
	const s3 = new S3Client({ forcePathStyle: true });

	const db = pgDatabase(new pg.Pool({ connectionString: databaseUrl, max: 5 }));
	return {
		db,
		accounts: accountsAdapter(db, isAccountSystem),
		live: {
			expose: async ({ sql, params }) => ({
				kind: 'neon',
				sealed: await realtime.seal({ query: rawSql(sql, params as never[]) })
			})
		},
		files: {
			put: async (key, body, contentType) => {
				await s3.send(
					new PutObjectCommand({ Bucket: bucket, Key: key, Body: body, ContentType: contentType })
				);
			},
			get: async (key) => {
				try {
					const res = await s3.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
					return res.Body ? await res.Body.transformToByteArray() : null;
				} catch (e) {
					if ((e as { name?: string }).name === 'NoSuchKey') return null;
					throw e;
				}
			},
			downloadUrl: (key, expiresIn) =>
				getSignedUrl(s3, new GetObjectCommand({ Bucket: bucket, Key: key }), { expiresIn })
		}
	};
}
