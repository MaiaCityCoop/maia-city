# maia: the Maia City board inside Claude Code

A Claude Code mod (I-31). Type `/maia` to open the Maia City pane: it lists the intents that
are defined and not yet claimed. **Take** claims one for this session (`intent.claim`, a lease
with a fencing token) and hands its brief to Claude as the first prompt. While you work, the mod
keeps the lease alive after every turn, hands messages from the board (`intent.inbox`) to
Claude on the next tool result while it works (I-26) and as prompts between turns, and when Claude opens a PR with `bun scripts/pr.ts` (as avenMAIA, the GitHub App, I-124) it records the PR number and a trace record on the
intent. **Release** frees the claim.

It uses the live Maia City MCP the session already has and opens no connection of its own
(I-200): the Maia City connector on your claude.ai account (Settings, Connectors; authorize it
once with your passkey and it reaches every Claude app), or any server that answers as live, such
as `claude mcp add --transport http maia <live MCP URL>` from the repository README. It finds that
server by what its `search` answers (`env: "live"`), never by its name, so the agent and the mod
share one sign-in, one set of tools and one MCP session. Without one, the status line and the pane
say so. The mod stores no token of its own.

Install:

    /plugin marketplace add MaiaCityCoop/maia.city
    /plugin install maia@maia-city

Develop: `claude plugin validate mods/maia` and `claude plugin test mods/maia`.

## Session files

While a session holds an intent's claim, the mod puts what the session produces on that intent
as artifacts (I-54): images pasted into the prompt, screenshots in a tool's result (the browser
pane, the simulator, an image file Claude reads), files Claude sends you with SendUserFile, and
artifacts it publishes (as links). The mod uploads them itself with `blob.put` and `artifact.add`,
so no bytes pass through the model. Each upload shows a toast naming the intent. The
**Session files** button in the pane turns this off. A session with no claim sends nothing, and
items over 5 MB are skipped and named. To take an artifact off an intent, use `ref.remove`.

## Workers

A session becomes a worker when its folder holds a `.maia-worker` file (or its first message is
`maia worker`). A worker takes the next intent delegated to Claude by itself, defines it if it
is an idea, builds it, opens the PR, writes progress to the intent's trace, and takes the next
one. Claim leases keep two workers off the same intent, and an intent that already has a PR
(`pr_number` set) is never taken again: the PR is its work now (I-36).
