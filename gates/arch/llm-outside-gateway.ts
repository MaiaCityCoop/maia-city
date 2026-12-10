// I-182 (rule 52 of I-175): api/ai.ts is the only file that talks to a model, and ask() the only
// way to chat. Counts, in api, scripts, mods and src outside api/ai.ts: OpenAI-style client calls
// (chat.completions, embeddings.create, audio.transcriptions), model endpoint paths
// (/chat/completions, /embeddings, /audio/transcriptions), an attested connection of its own
// (connectAci, aci.fetch) and a gateway's .chat({ ... }) called directly. Call ask(), or the
// embeddings and transcription functions of api/ai.ts, instead. Must be 0.
// The rule is a row of OUTSIDE in gates/arch/lib.ts (I-331).
import { outside } from './lib';

outside('llm-outside-gateway');
