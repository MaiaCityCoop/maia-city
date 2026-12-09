// Speech to text for the avenMAIA chat (I-39), behind one seam. On live it is RedPill's
// attested gateway, as for her model (api/ai.ts): the connection verifies the TEE attestation,
// the audio goes to POST /audio/transcriptions through the pinned transport, and the answer's
// receipt is verified before the transcript is used. Tests install a scripted gateway instead.
import { config } from './config';
import { credential } from './services';

export type AsrResult = { text: string; verified: boolean; receiptId?: string };
export type AsrGateway = { transcribe(audio: Blob): Promise<AsrResult> };

let installed: AsrGateway | null = null;

/** Tests (and only tests) swap the gateway. */
export function setAsrGateway(g: AsrGateway | null) {
	installed = g;
}

/** The gateway, or null when this environment has no key. */
export function getAsrGateway(): AsrGateway | null {
	if (installed) return installed;
	if (!credential('redpill')) return null;
	installed = redpillAsr();
	return installed;
}

/** The file name the transcription endpoint sees: its extension names the container. */
export function audioFileName(type: string): string {
	const sub = type.split(';')[0].split('/')[1] ?? 'webm';
	return `voice.${sub === 'mpeg' ? 'mp3' : sub.replace(/^x-/, '')}`;
}

function redpillAsr(): AsrGateway {
	type Aci = import('@phala/aci-verifier/runtime').AciConnection;
	let conn: Promise<Aci> | null = null;
	const open = async (): Promise<Aci> => {
		const { connectAci } = await import('@phala/aci-verifier/runtime');
		const aci = await connectAci({
			baseURL: config.ai.baseUrl,
			serving: { requireVerified: true, requireReceipt: true }
		});
		if (aci.identity.transcript.verdict.verified) return aci;
		await aci.close();
		throw new Error(`attestation not verified: ${aci.identity.transcript.verdict.line}`);
	};
	return {
		async transcribe(audio) {
			if (!conn) conn = open().catch((e) => ((conn = null), Promise.reject(e)));
			const aci = await conn;
			if (Date.now() >= aci.identity.expiresAt) await aci.refresh();
			const form = new FormData();
			form.append('file', audio, audioFileName(audio.type));
			form.append('model', config.ai.asrModel);
			const res = await aci.fetch(`${aci.baseURL.replace(/\/$/, '')}/audio/transcriptions`, {
				method: 'POST',
				headers: { authorization: `Bearer ${credential('redpill')}` },
				body: form
			});
			if (!res.ok) throw new Error(`transcription failed: ${res.status}`);
			const { text } = (await res.json()) as { text?: string };
			const audit = await aci.verifyReceipt();
			return {
				text: text ?? '',
				verified: audit.transcript.verdict.verified,
				receiptId: audit.receiptId
			};
		}
	};
}
