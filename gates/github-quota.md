# GitHub requests are shared

Every session uses one login's 5000 requests an hour.

- Wait for a PR with `bun scripts/wait-pr.ts <pr>`, run in the background.
- Never `gh run watch` or `gh pr checks --watch` without `--interval 30` or more.
- Do not poll in your own loop; where the app reports CI by itself, use that.
