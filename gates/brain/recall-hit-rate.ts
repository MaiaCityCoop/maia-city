// G (I-98) Recall hit rate on the fixed set: the share of the set's queries whose expected memory
// is in recall's top 5 (test/brain/recall-set.json). Meaning comes from the recorded vectors of
// the brain's embedding model (test/brain/recall-vectors.json), replayed: no network. Without a
// recording it measures words alone. A ratchet: it may only rise.
import { setEmbedder } from '../../api/brain/embed';
import { loadRecording, replay, score } from '../../test/brain/recall-set';

const { startLocal } = await import('../../api/local');
const local = await startLocal({
	dataDir: 'memory://',
	apiUrl: 'http://localhost:0',
	filesDir: `/tmp/maia-recall-set-${process.pid}`,
	log: () => {}
});
const { runOp } = await import('../../api/ops');
const recording = loadRecording();
setEmbedder(recording ? replay(recording) : null);
const agent = {
	id: 'u-set',
	name: 'Set',
	role: 'admin',
	liveRole: 'admin',
	agent: true,
	client: 'recall-set',
	session: 's-set'
};
const { rate, misses } = await score((op, input) => runOp(op, input, agent as never));
for (const m of misses) console.error(`miss: ${m}`);
await local.stop();
console.log(Math.round(rate * 1000) / 1000);
process.exit(0);
