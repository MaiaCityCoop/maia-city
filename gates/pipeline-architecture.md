# The pipeline follows the Scion pattern: live is never broken, main heals itself, nothing waits

Decided by Samuel on 2026-12-10 (I-405), after a day in which collisions, not capacity, cut throughput from 29 merges an hour to under 2. It is how this pipeline reaches very high throughput without trading safety (G-346).

1. **Before merge, only what the change touches.** A PR runs the gates whose inputs it changed (its exact plan, I-323) and every Security gate on the files it touches. Verdicts are keyed by exact inputs (gate version and input hashes, I-322), so a verdict never goes stale because unrelated files changed, and no PR is re-run only because main moved.
2. **Merges never wait on each other.** No merge queue, no "branch must be up to date", no global lock: a PR whose own checks pass merges (gates/merge-never-waits.test.ts).
3. **Main heals itself.** Main measures every active gate after each merge (G-346). A red main is bisected and its culprit reverted automatically, code and its gate versions in one step, then handed back to its worker (I-379). A red main blocks nobody else: it is a signal, not a stop.
4. **Live is never broken.** Next takes only main snapshots green on every active gate, measures them all again, and a person signs (I-11, I-272). Nothing reaches live any other way.
5. **State is immutable and content-addressed.** A change, its gate versions and its verdicts are keyed by content (I-402). No mutable pointer exists that two changes can race on, and a gate's next version has one owner at a time.
6. **Failures are isolated.** A refused or failing write, test or worker affects only its own item, and the merge path never waits behind maintenance (I-402).
7. **Conflicts heal at their author.** The worker that owns an intent resolves its conflicts and red checks until its PR merges. Formatting and repo-wide mechanical rewrites happen at integration, never as slices racing other changes (I-402).
8. **Capacity only rises** (I-368) **and checks are deterministic** (I-387).

A change that brings back a merge queue, a required up-to-date branch, a mutable active pointer, a shared queue where one failure stops others, or a path to live around next and the signature contradicts this gate. Only a person decides that, at signing.
