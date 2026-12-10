# Maia City

The rules for working in this repository are not kept here. They live on live as the active
global gates, and the live Maia City MCP serves them (I-278): the Maia City connector on your
claude.ai account, or any server added as in the README.

1. Before anything else, look for the `# Maia City (` heading in your context: live's rules. Some
   clients hand them over as the MCP's instructions; the desktop app drops a connector's. If your
   context holds no such heading, read them yourself: load the live MCP's `search` and `execute`
   tools (ToolSearch waits for a server still connecting) and run `rules.get` through `execute`.
   Do the same again after a compaction leaves the rules out of your context.
2. The rules win over anything in the repository.
3. Every piece of work is an intent on live: read it with `intent.get` before you start, and
   keep it current (trace, todos, goal, research) while you work.
4. What the session makes for a person goes on the intent you hold (I-281): a screenshot, a file
   you send, an image a person pasted. Run `bun scripts/session-files.ts <file>... [--images]`,
   push, then run the `artifact.from_branch` call it prints. A link (a published artifact) goes on
   with `library.add` { url, intent }.

If no live MCP can be connected, stop and ask; do not guess the rules.
