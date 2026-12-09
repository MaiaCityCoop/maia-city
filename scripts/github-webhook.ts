// I-220: registers (or corrects) the repository's webhook to live, with the secret derived from
// the App key, so no person has to create a secret or click through settings. Run by the
// github-webhook workflow on each push to live, with the App's token; idempotent. No package
// imports: the job never runs `bun install`.
import { webhookSecret } from '../api/webhook-secret';
import { HEALTH } from './reconcile';

const REPO = process.env.GITHUB_REPOSITORY ?? 'MaiaCityCoop/maia.city';
export const HOOK_URL = `${HEALTH.live}/webhooks/github`;
/** Every event the live API acts on (api/ops/github-events.ts). */
export const EVENTS = [
	'pull_request',
	'pull_request_review',
	'check_run',
	'check_suite',
	'status',
	'workflow_run'
];

function gh(args: string[], input?: string) {
	const p = Bun.spawnSync(['gh', ...args], {
		stdin: input ? new TextEncoder().encode(input) : undefined
	});
	return { ok: p.exitCode === 0, out: p.stdout.toString(), err: p.stderr.toString().trim() };
}

if (import.meta.main) {
	const key = process.env.MAIA_BOT_PRIVATE_KEY;
	if (!key) throw new Error('MAIA_BOT_PRIVATE_KEY is not set');
	const body = JSON.stringify({
		active: true,
		events: EVENTS,
		config: { url: HOOK_URL, content_type: 'json', secret: webhookSecret(key), insecure_ssl: '0' }
	});
	const list = gh(['api', `repos/${REPO}/hooks`]);
	if (!list.ok) {
		console.log(
			`::error::cannot read the repository's webhooks (${list.err}). The avenMAIA App needs the repository permission "Webhooks: read and write".`
		);
		process.exit(1);
	}
	const hooks = JSON.parse(list.out) as { id: number; config: { url?: string } }[];
	const mine = hooks.find((h) => h.config.url === HOOK_URL);
	const r = mine
		? gh(['api', '-X', 'PATCH', `repos/${REPO}/hooks/${mine.id}`, '--input', '-'], body)
		: gh(['api', '-X', 'POST', `repos/${REPO}/hooks`, '--input', '-'], body);
	if (!r.ok) {
		console.log(`::error::could not ${mine ? 'update' : 'create'} the webhook: ${r.err}`);
		process.exit(1);
	}
	console.log(`webhook ${mine ? 'updated' : 'created'}: ${HOOK_URL} (${EVENTS.join(', ')})`);
}
