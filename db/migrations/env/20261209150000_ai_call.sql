-- I-182 (rule 59 of I-175): one row per model call made through ask() (api/ai.ts): the prompt's
-- id@version, the model that answered, the tokens it read and wrote, what that cost in USD (null
-- for a model without a price in api/config.ts), how long it took, and whether it was answered
-- and verified.
CREATE TABLE ai_call (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  at timestamptz NOT NULL DEFAULT now(),
  prompt text NOT NULL,
  model text,
  input_tokens integer NOT NULL CHECK (input_tokens >= 0),
  output_tokens integer NOT NULL CHECK (output_tokens >= 0),
  cost_usd numeric(14, 8),
  ms integer NOT NULL CHECK (ms >= 0),
  ok boolean NOT NULL,
  verified boolean NOT NULL,
  error text
);
CREATE INDEX ai_call_prompt_at ON ai_call (prompt, at DESC);
