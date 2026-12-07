# maia: the Maia City board inside Claude Code

A Claude Code mod (I-31). Type `/maia` to open the Maia City pane: it lists the intents that
are defined and not yet claimed. **Take** claims one for this session (`intent.claim`, a lease
with a fencing token) and hands its brief to Claude as the first prompt. While you work, the mod
keeps the lease alive after every turn, turns messages from the board (`intent.inbox`) into
prompts, and when Claude runs `gh pr create` it records the PR number and a trace record on the
intent. **Release** frees the claim.

It brings its own `maia` MCP server (live's MCP, in `.mcp.json`): installing the mod is the
whole setup. The first call asks you to sign in with your Maia City passkey; the mod stores no
token of its own.

Install:

    /plugin marketplace add MaiaCityCoop/maia.city
    /plugin install maia@maia-city

Develop: `claude plugin validate mods/maia` and `claude plugin test mods/maia`.
