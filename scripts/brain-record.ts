// I-98: records the fixed recall set's vectors with the brain's embedding model, once, for the
// hit-rate gate to replay without network. Needs BRAIN_EMBED_URL, BRAIN_EMBED_KEY and
// BRAIN_EMBED_MODEL. Re-run after adding to test/brain/recall-set.json or changing the model.
import { writeFileSync } from 'node:fs';
import { hosted } from '../api/brain/embed';
import { textHash } from '../api/brain/passages';
import { encode, loadSet, RECORDING_FILE, textsOf } from '../test/brain/recall-set';

const { BRAIN_EMBED_URL: url, BRAIN_EMBED_KEY: key, BRAIN_EMBED_MODEL: model } = process.env;
if (!url || !key || !model)
	throw new Error('set BRAIN_EMBED_URL, BRAIN_EMBED_KEY and BRAIN_EMBED_MODEL');
const e = hosted(url, key, model);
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
writeFileSync(RECORDING_FILE, JSON.stringify({ model, dims, vectors }, null, '\t') + '\n');
console.log(`recorded ${texts.length} texts, ${dims} dims, model ${model}`);
