# One pipeline: everything is a function of content, and nothing is synced

Decided by Samuel on 2026-12-10 (I-405). That day live and GitHub each held their own copy of the same facts (gate versions, results, labels, which commits are known). Every step that synced them drifted, and every drift got one more mechanism: gate code grew from 184 to 35,383 lines in three days while throughput fell from 29 merges an hour to 10. This follows Anthropic's Scion: no merge queue, tests after merge and before deploy, automatic bisect and revert, conflicts fixed by Claude, a small protected core, and people who say no.

1. **Identity.** Everything is named by its content and never changes: a change is a tree, a result belongs to a test and its inputs, a build has a digest, a release is a signed digest.
2. **Derive, never sync.** State is computed from content and one append-only log of decisions (an intent decided, a change landed, a release signed). No fact is kept in two places: no label, check status or "active version" pointer repeats what live or the tree already says. The gates of a commit are the gate files it carries (I-408).
3. **No stage waits on the stage after it.**
   - **Build:** the author builds the change and tests it locally.
   - **Land:** a ready change lands on main at once. Landing only orders changes: it runs no tests, and there is no merge queue, no required up-to-date branch and no lock (gates/merge-never-waits.test.ts). A conflict goes back to its author, who resolves it.
   - **Prove:** one trusted run follows main's newest tree; changes that land meanwhile are covered by the next run. A red run is bisected and its culprit reverted automatically (I-379). A red main blocks nobody.
   - **Deploy:** next and live take a proven tree unchanged, so nothing is tested twice. Live needs a person's signature (I-11).
4. **Cost follows what a change touches.** A test declares its inputs, and a result is reused while its inputs are unchanged: every check runs once per content, on the trusted runner. The trusted run's time and the size of gates and tooling only fall; a change that raises either removes more than it adds. An incident is answered by removing what failed, not by a new gate.
5. **Trust has two sources:** the trusted runner's result for a tree and a person's signature on a release. A small protected core defines both: auth, access, secrets, deploy, signing, the trusted run's own definition and the Security gates. A change to the core needs a person's signature before it lands; everything else lands freely. Speed never trades against safety (G-346).

Parts of today's pipeline that differ (checks on pull requests, check statuses, gate versions held on live) are being removed. No change may extend them.

A change contradicts this gate when it brings back a merge queue, a required up-to-date branch or a lock; keeps a fact in a second place; tests a tree that already has a result; makes a stage wait for a later one; adds to the pipeline without removing more; or opens a path to live around the proven tree and the signature. Only a person decides that, at signing.
