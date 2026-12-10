------------------------------- MODULE Claims -------------------------------
(***************************************************************************)
(* I-210: claims and leases (api/ops/claims.ts, fence in api/ops/          *)
(* intents.ts; I-8, I-187, I-201, I-245) as TLC sees them. One statement   *)
(* decides a claim: free, released, lapsed, or ours to renew. A takeover   *)
(* raises the fencing token. A heartbeat needs the holder's current token *)
(* (a lapsed lease nobody took may be renewed). While a lease runs, only   *)
(* its holder edits the intent; the holder's edit renews it. Moving the    *)
(* intent out of the working states ends the claim.                        *)
(***************************************************************************)
EXTENDS Naturals

CONSTANTS Sessions, MaxToken

None == "none"

VARIABLES
    holder,   \* the session in the claim row, or None (released or ended)
    token,    \* the claim row's fencing token
    live,     \* expires_at > now()
    mine,     \* session -> the token it was last given (0: none)
    working,  \* the intent is idea, defined or working (HOLDABLE)
    edits     \* sessions whose edits were accepted while another's lease ran

vars == <<holder, token, live, mine, working, edits>>

Init ==
    /\ holder = None
    /\ token = 0
    /\ live = FALSE
    /\ mine = [s \in Sessions |-> 0]
    /\ working = TRUE
    /\ edits = {}

\* intent.claim: INSERT ... ON CONFLICT DO UPDATE ... WHERE free, lapsed or ours. Refused: claimed.
Claim(s) ==
    /\ working
    /\ holder = None \/ ~live \/ holder = s
    /\ token < MaxToken
    /\ LET t == IF holder = s /\ live THEN token ELSE token + 1 IN
       /\ token' = t
       /\ mine' = [mine EXCEPT ![s] = t]
    /\ holder' = s
    /\ live' = TRUE
    /\ UNCHANGED <<working, edits>>

\* intent.heartbeat: UPDATE ... WHERE holder = s AND token = t (lapsed or not).
Heartbeat(s) ==
    /\ working
    /\ holder = s /\ token = mine[s]
    /\ live' = TRUE
    /\ UNCHANGED <<holder, token, mine, working, edits>>

\* intent.release: held() first (holder, token, lease running), then the row is freed.
Release(s) ==
    /\ holder = s /\ token = mine[s] /\ live
    /\ holder' = None
    /\ live' = FALSE
    /\ UNCHANGED <<token, mine, working, edits>>

\* Time passes past expires_at.
Expire ==
    /\ live
    /\ live' = FALSE
    /\ UNCHANGED <<holder, token, mine, working, edits>>

\* fence(): an edit is refused while another session's lease runs on a working intent; the
\* holder's own edit renews its lease.
Edit(s) ==
    /\ ~(working /\ live /\ holder # None /\ holder # s)
    /\ edits' = IF working /\ live /\ holder # None /\ holder # s THEN edits \cup {s} ELSE edits
    /\ UNCHANGED <<holder, token, live, mine, working>>

\* intent.move out of the working states (merged, archived, a hand-back): endClaim().
Leave ==
    /\ working
    /\ working' = FALSE
    /\ holder' = None
    /\ live' = FALSE
    /\ UNCHANGED <<token, mine, edits>>

\* A hand-back brings it into work again.
Return ==
    /\ ~working
    /\ working' = TRUE
    /\ UNCHANGED <<holder, token, live, mine, edits>>

Next ==
    \/ \E s \in Sessions : Claim(s) \/ Heartbeat(s) \/ Release(s) \/ Edit(s)
    \/ Expire \/ Leave \/ Return

Spec == Init /\ [][Next]_vars

---------------------------------------------------------------------------
\* The sessions that may act as holder right now: their token is current and the lease runs.
Holds(s) == holder = s /\ token = mine[s] /\ live

\* A lease is never held by two.
OneHolder == \A s, t \in Sessions : Holds(s) /\ Holds(t) => s = t

\* Nobody edits a working intent while another session's lease runs.
NoForeignEdit == edits = {}

\* A session's token is never newer than the row's: tokens only grow.
TokensFenced == \A s \in Sessions : mine[s] <= token

\* Only a running claim lets a session act as holder; a stale token is fenced out.
StaleFenced == \A s \in Sessions : mine[s] # 0 /\ mine[s] < token => ~Holds(s)

\* Leaving the working states ends the claim.
EndedWhenDone == ~working => holder = None

\* Every takeover raises the token (an action property).
TakeoverRaises ==
    [][holder' # holder /\ holder' # None => token' > token \/ (live /\ holder = holder')]_vars
=============================================================================
