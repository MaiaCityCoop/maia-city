// I-182 (rule 58 of I-175): api/config.ts is the model registry. Counts string literals in api,
// scripts, mods and src outside api/config.ts that name a model (a family such as qwen, llama,
// gpt-, claude-opus|sonnet|haiku, gemini, mistral, deepseek, gemma, glm-, whisper, or a text-embedding model).
// Read config.ai or config.embed instead. Must be 0.
// The rule is a row of OUTSIDE in gates/arch/lib.ts (I-331).
import { outside } from './lib';

outside('model-names');
