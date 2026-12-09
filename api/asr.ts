// Speech to text for the avenMAIA chat (I-39), behind one seam. On live it is RedPill's
// attested gateway through api/ai.ts (attestedTranscribe), as for her model: the connection
// verifies the TEE attestation and the answer's receipt is verified before the transcript is
// used. Tests install a scripted gateway instead.
import { attestedTranscribe } from './ai';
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

/** RedPill's transcription through api/ai.ts's attested connection (I-182, rule 52). */
function redpillAsr(): AsrGateway {
	const transcribe = attestedTranscribe(credential('redpill'));
	return { transcribe: (audio) => transcribe(audio, audioFileName(audio.type)) };
}
