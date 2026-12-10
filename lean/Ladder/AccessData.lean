-- Written by scripts/lean-access.ts from api/access/*.json (I-349). Do not edit by hand:
-- run `bun scripts/lean-access.ts`. gates/access-proved.test.ts holds it current.
import Ladder.AccessSpec
namespace Ladder.Access

/-- api/access's two files. -/
def spec : Spec where
  caps := [
    ⟨false, false, none⟩, -- 0 actor.flows
    ⟨false, false, none⟩, -- 1 actor.get
    ⟨false, false, none⟩, -- 2 actor.kinds
    ⟨false, false, none⟩, -- 3 actor.route
    ⟨false, false, none⟩, -- 4 actor.send
    ⟨false, false, none⟩, -- 5 app.boot
    ⟨false, false, none⟩, -- 6 billing.backfill
    ⟨false, false, none⟩, -- 7 billing.cancel
    ⟨false, false, none⟩, -- 8 billing.change_plan
    ⟨false, false, none⟩, -- 9 billing.checkout
    ⟨false, false, none⟩, -- 10 billing.invoice
    ⟨false, false, none⟩, -- 11 billing.membership
    ⟨false, false, none⟩, -- 12 billing.order.any
    ⟨false, false, none⟩, -- 13 billing.orders
    ⟨false, false, none⟩, -- 14 billing.reconcile
    ⟨false, false, none⟩, -- 15 billing.resume
    ⟨false, false, none⟩, -- 16 billing.sync
    ⟨false, false, none⟩, -- 17 blob.put
    ⟨false, false, none⟩, -- 18 blob.text
    ⟨false, false, none⟩, -- 19 blob.url
    ⟨false, false, none⟩, -- 20 board.live
    ⟨false, false, none⟩, -- 21 brain.belief_correct
    ⟨false, false, none⟩, -- 22 brain.believe
    ⟨false, false, none⟩, -- 23 brain.capture
    ⟨false, false, none⟩, -- 24 brain.checks
    ⟨false, false, none⟩, -- 25 brain.context
    ⟨false, false, none⟩, -- 26 brain.correct
    ⟨false, false, none⟩, -- 27 brain.cue
    ⟨false, false, some [0]⟩, -- 28 brain.dream_claim
    ⟨false, false, some [0]⟩, -- 29 brain.dream_done
    ⟨false, false, none⟩, -- 30 brain.dream_material
    ⟨false, false, none⟩, -- 31 brain.forget
    ⟨false, false, none⟩, -- 32 brain.get
    ⟨false, false, none⟩, -- 33 brain.graph
    ⟨false, false, none⟩, -- 34 brain.handoff
    ⟨false, false, none⟩, -- 35 brain.handoff_remove
    ⟨false, false, none⟩, -- 36 brain.health
    ⟨false, false, none⟩, -- 37 brain.introduce
    ⟨true, false, none⟩, -- 38 brain.job_set
    ⟨false, false, none⟩, -- 39 brain.jobs
    ⟨false, false, none⟩, -- 40 brain.journal
    ⟨false, false, none⟩, -- 41 brain.list
    ⟨false, false, none⟩, -- 42 brain.mail
    ⟨false, false, none⟩, -- 43 brain.maintain
    ⟨false, false, none⟩, -- 44 brain.page
    ⟨true, false, none⟩, -- 45 brain.person_rule
    ⟨false, false, none⟩, -- 46 brain.recall
    ⟨false, false, none⟩, -- 47 brain.reflect
    ⟨false, false, none⟩, -- 48 brain.shown
    ⟨false, false, none⟩, -- 49 brain.summary
    ⟨true, false, none⟩, -- 50 brain.unfenced
    ⟨false, false, none⟩, -- 51 brain.upkeep
    ⟨false, false, none⟩, -- 52 brain.wake
    ⟨false, false, none⟩, -- 53 ci.carry
    ⟨false, false, none⟩, -- 54 ci.passed
    ⟨false, false, none⟩, -- 55 dashboard.summary
    ⟨false, false, none⟩, -- 56 decision.list
    ⟨false, false, none⟩, -- 57 duplicates.list
    ⟨false, false, none⟩, -- 58 game.hello
    ⟨false, false, none⟩, -- 59 gate.apply
    ⟨false, false, none⟩, -- 60 gate.audit
    ⟨false, false, none⟩, -- 61 gate.define
    ⟨false, false, none⟩, -- 62 gate.finish
    ⟨false, false, none⟩, -- 63 gate.from_branch
    ⟨false, false, none⟩, -- 64 gate.get
    ⟨false, false, none⟩, -- 65 gate.library
    ⟨false, false, none⟩, -- 66 gate.list
    ⟨false, false, none⟩, -- 67 gate.preview
    ⟨false, false, none⟩, -- 68 gate.plan
    ⟨false, false, none⟩, -- 69 gate.report
    ⟨false, false, none⟩, -- 70 gate.reports
    ⟨false, false, none⟩, -- 71 gate.retire
    ⟨false, false, none⟩, -- 72 gate.reuse
    ⟨false, false, none⟩, -- 73 gate.skill
    ⟨false, false, none⟩, -- 74 gate.source
    ⟨false, false, none⟩, -- 75 gate.sources
    ⟨false, false, none⟩, -- 76 gate.withdraw
    ⟨false, false, none⟩, -- 77 harness.metrics
    ⟨false, false, none⟩, -- 78 pipeline.health
    ⟨false, false, none⟩, -- 79 identity.create
    ⟨false, false, none⟩, -- 80 identity.get
    ⟨false, false, none⟩, -- 81 identity.link
    ⟨false, false, none⟩, -- 82 identity.list
    ⟨false, false, none⟩, -- 83 identity.merge
    ⟨false, false, none⟩, -- 84 identity.move
    ⟨false, false, none⟩, -- 85 identity.update
    ⟨false, false, none⟩, -- 86 intent.ask
    ⟨false, false, none⟩, -- 87 intent.claim
    ⟨false, false, none⟩, -- 88 intent.create
    ⟨false, false, none⟩, -- 89 intent.decide
    ⟨false, false, none⟩, -- 90 intent.delegate
    ⟨false, false, none⟩, -- 91 intent.get
    ⟨false, false, none⟩, -- 92 intent.heartbeat
    ⟨false, false, none⟩, -- 93 intent.changes
    ⟨false, false, none⟩, -- 94 intent.inbox
    ⟨false, false, none⟩, -- 95 intent.list
    ⟨false, false, none⟩, -- 96 intent.live
    ⟨false, false, none⟩, -- 97 intent.live_claims
    ⟨false, false, none⟩, -- 98 intent.live_prs
    ⟨false, false, none⟩, -- 99 intent.live_gates
    ⟨false, false, none⟩, -- 100 intent.message
    ⟨false, false, none⟩, -- 101 intent.move
    ⟨false, false, none⟩, -- 102 intent.overlaps
    ⟨false, false, none⟩, -- 103 intent.pr_status
    ⟨false, false, none⟩, -- 104 intent.progress
    ⟨false, false, none⟩, -- 105 intent.needs
    ⟨false, false, none⟩, -- 106 intent.waits
    ⟨false, false, none⟩, -- 107 intent.queue
    ⟨false, false, none⟩, -- 108 intent.release
    ⟨false, false, none⟩, -- 109 intent.require
    ⟨false, false, none⟩, -- 110 intent.update
    ⟨false, false, none⟩, -- 111 maia.chat
    ⟨false, false, none⟩, -- 112 maia.history
    ⟨false, false, none⟩, -- 113 mail.flows
    ⟨true, false, none⟩, -- 114 mail.get
    ⟨true, false, none⟩, -- 115 mail.list
    ⟨false, false, none⟩, -- 116 mcp.use
    ⟨false, false, none⟩, -- 117 members.list
    ⟨true, true, none⟩, -- 118 members.role_challenge
    ⟨true, true, none⟩, -- 119 members.set_role
    ⟨false, false, none⟩, -- 120 onboarding.invite
    ⟨false, false, none⟩, -- 121 onboarding.invite.self
    ⟨false, false, none⟩, -- 122 onboarding.invite.without_citizenship
    ⟨false, false, none⟩, -- 123 onboarding.status
    ⟨true, false, none⟩, -- 124 outside.unfenced
    ⟨false, false, none⟩, -- 125 ref.add
    ⟨false, false, none⟩, -- 126 ref.remove
    ⟨true, false, none⟩, -- 127 release.challenge
    ⟨false, false, none⟩, -- 128 release.pending
    ⟨false, false, none⟩, -- 129 release.recheck
    ⟨true, false, none⟩, -- 130 release.sign
    ⟨false, false, none⟩, -- 131 rules.get
    ⟨false, false, none⟩, -- 132 artifact.add
    ⟨false, false, none⟩, -- 133 intent.pr
    ⟨false, false, none⟩, -- 134 artifact.from_branch
    ⟨false, false, none⟩, -- 135 artifact.author
    ⟨false, false, none⟩, -- 136 artifact.get
    ⟨false, false, none⟩, -- 137 artifact.ingest
    ⟨false, false, none⟩, -- 138 artifact.library
    ⟨false, false, none⟩, -- 139 artifact.list
    ⟨false, false, none⟩, -- 140 artifact.update
    ⟨false, false, none⟩, -- 141 runtime.report
    ⟨false, false, none⟩, -- 142 stage.report
    ⟨false, false, none⟩, -- 143 state.advance
    ⟨false, false, none⟩, -- 144 state.candidates
    ⟨false, false, none⟩, -- 145 state.last_green
    ⟨false, false, none⟩, -- 146 state.merged
    ⟨false, false, none⟩, -- 147 state.propose
    ⟨false, false, none⟩, -- 148 state.queue
    ⟨false, false, none⟩, -- 149 state.red
    ⟨false, false, none⟩, -- 150 state.red_train
    ⟨false, false, none⟩, -- 151 state.sync
    ⟨false, false, none⟩, -- 152 storage.test_upload
    ⟨true, false, none⟩, -- 153 stories.approve
    ⟨false, false, none⟩, -- 154 stories.cancel
    ⟨false, false, none⟩, -- 155 stories.create_story
    ⟨false, false, none⟩, -- 156 stories.destinations
    ⟨false, false, none⟩, -- 157 stories.draft
    ⟨false, false, none⟩, -- 158 stories.drop
    ⟨false, false, none⟩, -- 159 stories.edit
    ⟨false, false, none⟩, -- 160 stories.publish
    ⟨false, false, none⟩, -- 161 stories.reconcile
    ⟨false, false, none⟩, -- 162 stories.reschedule
    ⟨false, false, none⟩, -- 163 stories.stories
    ⟨false, false, none⟩, -- 164 stories.story
    ⟨false, false, none⟩, -- 165 stories.submit
    ⟨false, false, none⟩, -- 166 stories.update_story
    ⟨false, false, none⟩, -- 167 todo.add
    ⟨false, false, none⟩, -- 168 todo.remove
    ⟨false, false, none⟩, -- 169 todo.update
    ⟨false, false, none⟩, -- 170 trace.append
    ⟨false, false, none⟩, -- 171 trace.of
    ⟨false, false, none⟩, -- 172 village.join
    ⟨false, false, none⟩ -- 173 voice.use
  ]
  groups := [
    ⟨false, [], [5, 7, 8, 9, 10, 11, 13, 15, 58, 120, 123, 172]⟩, -- 0 traveler
    ⟨false, [0], [0, 1, 2, 3, 4, 171, 12, 14, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 44, 45, 46, 47, 48, 49, 50, 124, 51, 52, 55, 56, 57, 60, 61, 63, 64, 65, 66, 67, 71, 73, 76, 77, 78, 79, 80, 81, 82, 83, 84, 85, 86, 87, 88, 89, 90, 91, 92, 94, 95, 105, 96, 97, 98, 99, 100, 101, 102, 93, 103, 104, 106, 107, 108, 109, 110, 111, 112, 113, 114, 115, 116, 117, 118, 119, 121, 122, 125, 126, 127, 128, 129, 130, 131, 132, 134, 133, 135, 136, 137, 138, 139, 140, 152, 153, 154, 155, 156, 157, 158, 159, 160, 161, 162, 163, 164, 165, 166, 167, 168, 169, 170, 173]⟩, -- 1 admin
    ⟨true, [], [21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 44, 46, 47, 48, 49, 51, 52, 55, 64, 65, 66, 79, 80, 81, 82, 83, 84, 85, 86, 87, 88, 89, 90, 91, 92, 94, 95, 105, 96, 97, 98, 99, 100, 101, 102, 93, 103, 104, 106, 107, 108, 109, 110, 132, 134, 133, 135, 136, 137, 138, 139, 140, 131, 167, 168, 169, 170, 171]⟩, -- 2 avenmaia
    ⟨false, [], [53, 59, 62, 68, 69, 70, 72, 74, 75, 141, 142, 143, 144, 145, 146, 147, 148, 149, 150, 151]⟩, -- 3 ci-gates
    ⟨false, [], [54]⟩, -- 4 ci-workflow
    ⟨false, [], [6, 16]⟩ -- 5 billing-runner
  ]
  roles := [
    [1], -- 0 admin
    [0] -- 1 traveler
  ]
  clients := [
    none, -- 0 Claude
    some [2] -- 1 avenMAIA
  ]

/-- Each group's closure as a bit mask, by group index: Ladder.Access.masks_checked proves them. -/
def closureMasks : List Nat := [
    5986310706507390316014255139048751671004618370887584, -- 0 traveler
    23945237119826335737825975958708205965361369088720831, -- 1 admin
    5799238499713893672909330229865548884757692909879296, -- 2 avenmaia
    5706203177674023196340515375010667031185850368, -- 3 ci-gates
    18014398509481984, -- 4 ci-workflow
    65600 -- 5 billing-runner
]

/-- How many capabilities are declared: indexes below this one. -/
def declared : Nat := 174

/-- What the TypeScript authorize allowed each principal kind: bit i for capability i. -/
def allowedByTypescript : List (Principal × Nat) := [
    (⟨some 0, false, none⟩, 23945237119826335737825975958708205965361368283414463), -- 149 allowed: admin, person
    (⟨some 0, true, some 0⟩, 23945225701843240492619291569576062501371260266545087), -- 140 allowed: admin, agent Claude
    (⟨some 0, true, some 1⟩, 5799238499713893672909330229865548884757417226665984), -- 78 allowed: admin, agent avenMAIA
    (⟨some 0, true, none⟩, 23945225701843240492619291569576062501371259461238719), -- 138 allowed: admin, agent Some Other Agent
    (⟨some 0, true, none⟩, 23945225701843240492619291569576062501371259461238719), -- 138 allowed: admin, agent with no client
    (⟨some 1, false, none⟩, 5986310706507390316014255139048751671004618370887584), -- 12 allowed: traveler, person
    (⟨some 1, true, some 0⟩, 5986310706507390316014255139048751671004618370887584), -- 12 allowed: traveler, agent Claude
    (⟨some 1, true, some 1⟩, 0), -- 0 allowed: traveler, agent avenMAIA
    (⟨some 1, true, none⟩, 5986310706507390316014255139048751671004618370887584), -- 12 allowed: traveler, agent Some Other Agent
    (⟨some 1, true, none⟩, 5986310706507390316014255139048751671004618370887584), -- 12 allowed: traveler, agent with no client
    (⟨none, false, none⟩, 0), -- 0 allowed: no role, person
    (⟨none, true, some 0⟩, 0), -- 0 allowed: no role, agent Claude
    (⟨none, true, some 1⟩, 0), -- 0 allowed: no role, agent avenMAIA
    (⟨none, true, none⟩, 0), -- 0 allowed: no role, agent Some Other Agent
    (⟨none, true, none⟩, 0), -- 0 allowed: no role, agent with no client
    (⟨none, false, none⟩, 0), -- 0 allowed: system, person
    (⟨none, true, some 0⟩, 0), -- 0 allowed: system, agent Claude
    (⟨none, true, some 1⟩, 0), -- 0 allowed: system, agent avenMAIA
    (⟨none, true, none⟩, 0), -- 0 allowed: system, agent Some Other Agent
    (⟨none, true, none⟩, 0), -- 0 allowed: system, agent with no client
    (⟨none, false, none⟩, 0), -- 0 allowed: no-such-role, person
    (⟨none, true, some 0⟩, 0), -- 0 allowed: no-such-role, agent Claude
    (⟨none, true, some 1⟩, 0), -- 0 allowed: no-such-role, agent avenMAIA
    (⟨none, true, none⟩, 0), -- 0 allowed: no-such-role, agent Some Other Agent
    (⟨none, true, none⟩, 0) -- 0 allowed: no-such-role, agent with no client
]

end Ladder.Access
