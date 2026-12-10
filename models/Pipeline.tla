------------------------------ MODULE Pipeline ------------------------------
(***************************************************************************)
(* I-288: the PR pipeline as TLC sees it. A push starts a gate run whose   *)
(* plan is pinned (api/ops/ci.ts planFor, I-76): the intent's own gate at  *)
(* the version proposed then. The run measures its plan and gate.finish    *)
(* posts 'maia judge': green only with every planned gate passed and no    *)
(* open work (open-work.ts, I-144). A red check may be re-run; a re-run    *)
(* plans again when the proposed versions changed (I-241). Auto-merge     *)
(* lands a green PR and the judge applies its gate changes on main         *)
(* (applyGateChanges, I-14). Main measures what the PR could not (gates    *)
(* activated after its plan, I-76); a red main is bisected and the guilty  *)
(* intent handed back (state.red: restoreGateChanges), then the revert PR  *)
(* lands (I-22). A green main promotes main's tested commit to next; a     *)
(* red next blames its train's guilty commit (state.red_train, I-24); a    *)
(* green next goes live with a signed release (I-56, I-11).                *)
(*                                                                         *)
(* Three switches name how today's code behaves, and the configs say what *)
(* each promise depends on:                                                *)
(*   RecheckOnDefine   gate.define posts the judge check again (I-166 does *)
(*                     it for todos only): FALSE today.                    *)
(*   OpenWorkByVersion open work asks for a pass of the version proposed,  *)
(*                     not of any version of the gate: FALSE today.        *)
(*   RestoreChains     a hand-back restores a gate only where its version  *)
(*                     is still the active one, and re-links a later       *)
(*                     intent's change to what it replaced: FALSE today.   *)
(***************************************************************************)
EXTENDS Naturals, Sequences, FiniteSets

CONSTANTS
    PRs,               \* intents, each shipped by one PR
    Shared,            \* the intents that propose a new version of one shared gate S
    MaxVer,            \* versions of its own gate an intent may propose
    MaxRuns,           \* gate runs (pushes and re-runs) per PR
    RecheckOnDefine,
    OpenWorkByVersion,
    RestoreChains

Base == "base"        \* S's version before any of these intents

VARIABLES
    st,        \* p -> open | merged | blamed (handed back, revert not landed) | reverted
    fault,     \* p -> what p's merged code breaks: none | main (a gate main measures) | next (smoke)
    ownVer,    \* p -> the version of p's own gate proposed on the intent (0: none yet)
    run,       \* p -> idle | running | done: the gate run of p's head
    planVer,   \* p -> the own-gate version pinned in that run's plan (0: none)
    measured,  \* p -> own-gate versions with a passing verdict on p's head
    check,     \* p -> none | red | green: the 'maia judge' check on p's head
    runs,      \* p -> gate runs so far
    order,     \* PRs in the order they merged into main
    ownActive, \* intents whose own gate is active (measured on main)
    sVer,      \* the active version of S: Base or the intent whose version it is
    prev,      \* p -> the version p's merge replaced on S (gate_change.prev_def_hash)
    nextSet,   \* the intents whose code next serves
    liveSet    \* the intents whose code live serves

vars == <<st, fault, ownVer, run, planVer, measured, check, runs, order, ownActive, sVer, prev,
          nextSet, liveSet>>

TypeOK ==
    /\ st \in [PRs -> {"open", "merged", "blamed", "reverted"}]
    /\ fault \in [PRs -> {"none", "main", "next"}]
    /\ ownVer \in [PRs -> 0..MaxVer]
    /\ run \in [PRs -> {"idle", "running", "done"}]
    /\ planVer \in [PRs -> 0..MaxVer]
    /\ measured \in [PRs -> SUBSET (1..MaxVer)]
    /\ check \in [PRs -> {"none", "red", "green"}]
    /\ runs \in [PRs -> 0..MaxRuns]
    /\ ownActive \subseteq PRs
    /\ sVer \in Shared \cup {Base}
    /\ prev \in [PRs -> Shared \cup {Base}]
    /\ nextSet \subseteq PRs /\ liveSet \subseteq PRs

Init ==
    /\ st = [p \in PRs |-> "open"]
    /\ fault = [p \in PRs |-> "none"]
    /\ ownVer = [p \in PRs |-> 0]
    /\ run = [p \in PRs |-> "idle"]
    /\ planVer = [p \in PRs |-> 0]
    /\ measured = [p \in PRs |-> {}]
    /\ check = [p \in PRs |-> "none"]
    /\ runs = [p \in PRs |-> 0]
    /\ order = <<>>
    /\ ownActive = {}
    /\ sVer = Base
    /\ prev = [p \in PRs |-> Base]
    /\ nextSet = {} /\ liveSet = {}

---------------------------------------------------------------------------
\* openWork(): the intent's own gate is open unless a passing verdict on this head answers it.
Open(p, v, m) == v > 0 /\ IF OpenWorkByVersion THEN v \notin m ELSE m = {}

\* gate.finish: every planned gate was measured (the run measures its plan), so open work decides.
Verdict(p, v, m) == IF Open(p, v, m) THEN "red" ELSE "green"

\* A push: a new head, a new run whose plan pins the version proposed now. Verdicts are per commit.
Push(p) ==
    /\ st[p] = "open" /\ runs[p] < MaxRuns
    /\ run' = [run EXCEPT ![p] = "running"]
    /\ planVer' = [planVer EXCEPT ![p] = ownVer[p]]
    /\ measured' = [measured EXCEPT ![p] = {}]
    /\ check' = [check EXCEPT ![p] = "none"]
    /\ runs' = [runs EXCEPT ![p] = @ + 1]
    /\ UNCHANGED <<st, fault, ownVer, order, ownActive, sVer, prev, nextSet, liveSet>>

\* A re-run of a red check, same head: it plans again when the proposed versions changed (I-241).
Rerun(p) ==
    /\ st[p] = "open" /\ run[p] = "done" /\ check[p] = "red" /\ runs[p] < MaxRuns
    /\ run' = [run EXCEPT ![p] = "running"]
    /\ planVer' = [planVer EXCEPT ![p] = ownVer[p]]
    /\ check' = [check EXCEPT ![p] = "none"]
    /\ runs' = [runs EXCEPT ![p] = @ + 1]
    /\ UNCHANGED <<st, fault, ownVer, measured, order, ownActive, sVer, prev, nextSet, liveSet>>

\* The run measures its pinned plan and gate.finish posts the check.
Measure(p) ==
    /\ run[p] = "running"
    /\ LET m == measured[p] \cup (IF planVer[p] > 0 THEN {planVer[p]} ELSE {}) IN
       /\ measured' = [measured EXCEPT ![p] = m]
       /\ check' = [check EXCEPT ![p] = Verdict(p, ownVer[p], m)]
    /\ run' = [run EXCEPT ![p] = "done"]
    /\ UNCHANGED <<st, fault, ownVer, planVer, runs, order, ownActive, sVer, prev, nextSet, liveSet>>

\* gate.define on the intent while its PR is open: a new version of its own gate is proposed.
Define(p) ==
    /\ st[p] = "open" /\ ownVer[p] < MaxVer
    /\ ownVer' = [ownVer EXCEPT ![p] = @ + 1]
    /\ check' = IF RecheckOnDefine /\ run[p] = "done"
                THEN [check EXCEPT ![p] = Verdict(p, ownVer[p] + 1, measured[p])]
                ELSE check
    /\ UNCHANGED <<st, fault, run, planVer, measured, runs, order, ownActive, sVer, prev,
                   nextSet, liveSet>>

\* Auto-merge lands a green PR; its code may break what only main or next measures. The judge
\* applies the intent's gate changes, keeping what each replaced.
Merge(p) ==
    /\ st[p] = "open" /\ check[p] = "green"
    /\ \E f \in {"none", "main", "next"} : fault' = [fault EXCEPT ![p] = f]
    /\ st' = [st EXCEPT ![p] = "merged"]
    /\ order' = Append(order, p)
    /\ ownActive' = IF ownVer[p] > 0 THEN ownActive \cup {p} ELSE ownActive
    /\ IF p \in Shared
       THEN /\ prev' = [prev EXCEPT ![p] = sVer]
            /\ sVer' = p
       ELSE UNCHANGED <<prev, sVer>>
    /\ UNCHANGED <<ownVer, run, planVer, measured, check, runs, nextSet, liveSet>>

\* The code main holds: merged, or handed back with its revert not landed yet.
MainCode == {p \in PRs : st[p] \in {"merged", "blamed"}}
MainRed == \E p \in MainCode : fault[p] = "main"
NextRed == \E p \in nextSet : fault[p] # "none"

\* restoreGateChanges: S goes back to what p's merge replaced.
RestoreS(p) ==
    IF ~RestoreChains
    THEN /\ sVer' = prev[p]
         /\ UNCHANGED prev
    ELSE /\ sVer' = IF sVer = p THEN prev[p] ELSE sVer
         /\ prev' = [q \in PRs |-> IF q \in Shared /\ st[q] = "merged" /\ prev[q] = p
                                   THEN prev[p] ELSE prev[q]]

\* Bisect blames p (red main: state.red; red next: state.red_train) and hands its intent back.
Blame(p) ==
    /\ st[p] = "merged"
    /\ fault[p] = "main" \/ (fault[p] = "next" /\ p \in nextSet)
    /\ st' = [st EXCEPT ![p] = "blamed"]
    /\ ownActive' = ownActive \ {p}
    /\ IF p \in Shared THEN RestoreS(p) ELSE UNCHANGED <<prev, sVer>>
    /\ UNCHANGED <<fault, ownVer, run, planVer, measured, check, runs, order, nextSet, liveSet>>

\* The revert PR (I-22) lands: p's code leaves main.
RevertLands(p) ==
    /\ st[p] = "blamed"
    /\ st' = [st EXCEPT ![p] = "reverted"]
    /\ UNCHANGED <<fault, ownVer, run, planVer, measured, check, runs, order, ownActive, sVer, prev,
                   nextSet, liveSet>>

\* A green main run promotes the commit it tested to next.
PromoteNext ==
    /\ ~MainRed /\ nextSet # MainCode
    /\ nextSet' = MainCode
    /\ UNCHANGED <<st, fault, ownVer, run, planVer, measured, check, runs, order, ownActive, sVer,
                   prev, liveSet>>

\* A signed release of a green next goes live.
PromoteLive ==
    /\ ~NextRed /\ liveSet # nextSet
    /\ liveSet' = nextSet
    /\ UNCHANGED <<st, fault, ownVer, run, planVer, measured, check, runs, order, ownActive, sVer,
                   prev, nextSet>>

\* Nothing is left that must happen: no run measuring, nothing red or waiting to be promoted.
Settled ==
    /\ \A p \in PRs : run[p] # "running" /\ st[p] # "blamed"
    /\ ~MainRed /\ ~NextRed /\ nextSet = MainCode /\ liveSet = nextSet
    /\ UNCHANGED vars

Next ==
    \/ \E p \in PRs : Push(p) \/ Rerun(p) \/ Measure(p) \/ Define(p) \/ Merge(p)
                      \/ Blame(p) \/ RevertLands(p)
    \/ PromoteNext \/ PromoteLive
    \/ Settled

Fairness ==
    /\ \A p \in PRs : WF_vars(Measure(p)) /\ WF_vars(Blame(p)) /\ WF_vars(RevertLands(p))
    /\ WF_vars(PromoteNext) /\ WF_vars(PromoteLive)

Spec == Init /\ [][Next]_vars /\ Fairness

---------------------------------------------------------------------------
\* No PR merges with a version of its intent's own gate unmeasured on its head (#435, #486, #492).
OwnGatesMeasured == \A p \in PRs : st[p] # "open" => ownVer[p] = 0 \/ ownVer[p] \in measured[p]

\* A merged PR's check was green on the head it merged.
MergedGreen == \A p \in PRs : st[p] # "open" => check[p] = "green"

\* An intent's own gate is active exactly while its PR stays merged and not handed back.
GatesFollowCode == ownActive = {p \in PRs : st[p] = "merged" /\ ownVer[p] > 0}

\* A hand-back never drops a version a still-merged intent requires: S is at the version of the
\* last still-merged intent that proposed one, or at its base.
LastShared ==
    LET kept == SelectSeq(order, LAMBDA q : q \in Shared /\ st[q] = "merged") IN
    IF kept = <<>> THEN Base ELSE kept[Len(kept)]
RevertKeepsGates == sVer = LastShared

\* Only a guilty commit is reverted.
OnlyGuiltyReverted == \A p \in PRs : st[p] \in {"blamed", "reverted"} => fault[p] # "none"

\* next only takes a commit main judged green; live only what next judged green.
NextFromGreenMain == \A p \in nextSet : fault[p] # "main"
LiveIsGreen == \A p \in liveSet : fault[p] = "none"

\* Every red main and red next heals, and live catches up with main.
Heals == /\ [](MainRed => <>~MainRed)
         /\ [](NextRed => <>~NextRed)
CatchesUp == <>[](liveSet = MainCode)
=============================================================================
