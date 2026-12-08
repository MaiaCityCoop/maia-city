// I-98: records the fixed recall set's vectors with the brain's embedding model, once, for the
// hit-rate gate to replay without network. Uses the brain's defaults (api/config.ts embed:
// Qwen3 Embedding 8B in RedPill's TEE, 1024 dimensions); the key comes from the environment:
//   REDPILL_API_KEY=... bun scripts/brain-record.ts
// Re-run after adding to test/brain/recall-set.json or changing the model, then
// bun scripts/brain-calibrate.ts.
import { writeFileSync } from 'node:fs';
import { hosted } from '../api/brain/embed';
import { textHash } from '../api/brain/passages';
import { encode, loadSet, RECORDING_FILE, textsOf } from '../test/brain/recall-set';

const env = process.env;
const key = env.BRAIN_EMBED_KEY ?? env.REDPILL_API_KEY;
if (!key) throw new Error('set REDPILL_API_KEY (or BRAIN_EMBED_KEY)');
const url = env.BRAIN_EMBED_URL ?? env.REDPILL_BASE_URL ?? 'https://tee.redpill.ai/v1';
const model = env.BRAIN_EMBED_MODEL ?? 'qwen/qwen3-embedding-8b';
const e = hosted(url, key, model, Number(env.BRAIN_EMBED_DIMS ?? 1024));
const texts = textsOf(loadSet());
const vectors: Record<string, string> = {};
let dims = 0;
for (let i = 0; i < texts.length; i += 32) {
	const batch = texts.slice(i, i + 32);
	const got = await e.embed(batch);
	batch.forEach((t, k) => {
		dims = got[k].length;
		vectors[textHash(t)] = encode(got[k]);
	});
}
writeFileSync(RECORDING_FILE, JSON.stringify({ model: e.model, dims, vectors }, null, '\t') + '\n');
console.log(`recorded ${texts.length} texts, ${dims} dims, model ${e.model}`);
