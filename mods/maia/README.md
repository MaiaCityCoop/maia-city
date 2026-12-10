# maia: Maia City inside Claude Code

A Claude Code mod (I-31). It carries what nothing else carries yet for a local session (I-217):

- the claim the agent takes with `intent.claim`: its lease kept alive, and messages from the board
  handed to the agent on the next tool result (I-26) and between turns;
- the session's files put on the claimed intent (I-54, below).

Type `/maia` to see the intent this session holds and to switch session files on or off. The
board itself is on the web, delegated intents are built by cloud workers (cloud/worker.md), live
links a PR to its intent by branch, and the Maia dreaming cloud task dreams. Each part left here
has its own intent to move it out (I-280, I-281); I-282 then deletes the mod. Live's rules already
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

While a session holds an intent's claim, the mod puts what the session produces on that intent
as artifacts (I-54): images pasted into the prompt, screenshots in a tool's result (the browser
pane, the simulator, an image file Claude reads), files Claude sends you with SendUserFile, and
artifacts it publishes (as links). The mod uploads them itself with `blob.put` and `artifact.add`,
so no bytes pass through the model. Each upload shows a toast naming the intent. The
**Session files** button in the `/maia` pane turns this off. A session with no claim sends nothing, and
items over 5 MB are skipped and named. To take an artifact off an intent, use `ref.remove`.
