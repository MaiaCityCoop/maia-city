# maia: Maia City inside Claude Code

A Claude Code mod (I-31). It carries what nothing else carries yet for a local session (I-217):

- the claim the agent takes with `intent.claim`: its lease kept alive, and messages from the board
  handed to the agent on the next tool result (I-26) and between turns.

Type `/maia` to see the intent this session holds. The
board itself is on the web, delegated intents are built by cloud workers (cloud/worker.md), live
links a PR to its intent by branch, and the Maia dreaming cloud task dreams. Each part left here
has its own intent to move it out (I-280); I-282 then deletes the mod. Live's rules already
moved out (I-278): CLAUDE.md has every session read them with `rules.get` when its client drops
the MCP's instructions. The shared brain too (I-279): live's MCP briefs every session itself, the
wake after the rules on connect and in `rules.get`, a cue on `intent.claim` (add
`?project=<repository>` to the MCP URL for another repository's memory).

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

The mod no longer puts a session's files on its intent (I-281). Any session does that itself,
with no mod: `bun scripts/session-files.ts <file>... [--images]` commits the files on the intent's
branch and takes them off again in the next commit, and after the push `artifact.from_branch`
has live read them there. Links go on with `library.add`.
