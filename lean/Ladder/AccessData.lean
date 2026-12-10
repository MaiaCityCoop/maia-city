-- Written by scripts/lean-access.ts from api/access's files (I-349). Do not edit by hand:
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
    ⟨false, false, none⟩, -- 6 artifact.add
    ⟨false, false, none⟩, -- 7 artifact.author
    ⟨false, false, none⟩, -- 8 artifact.from_branch
    ⟨false, false, none⟩, -- 9 artifact.get
    ⟨false, false, none⟩, -- 10 artifact.ingest
    ⟨false, false, none⟩, -- 11 artifact.library
    ⟨false, false, none⟩, -- 12 artifact.list
    ⟨false, false, none⟩, -- 13 artifact.update
    ⟨false, false, none⟩, -- 14 billing.backfill
    ⟨false, false, none⟩, -- 15 billing.cancel
    ⟨false, false, none⟩, -- 16 billing.change_plan
    ⟨false, false, none⟩, -- 17 billing.checkout
    ⟨false, false, none⟩, -- 18 billing.invoice
    ⟨false, false, none⟩, -- 19 billing.membership
    ⟨false, false, none⟩, -- 20 billing.order.any
    ⟨false, false, none⟩, -- 21 billing.orders
    ⟨false, false, none⟩, -- 22 billing.reconcile
    ⟨false, false, none⟩, -- 23 billing.resume
    ⟨false, false, none⟩, -- 24 billing.sync
    ⟨false, false, none⟩, -- 25 blob.put
    ⟨false, false, none⟩, -- 26 blob.text
    ⟨false, false, none⟩, -- 27 blob.url
    ⟨false, false, none⟩, -- 28 board.live
    ⟨false, false, none⟩, -- 29 brain.belief_correct
    ⟨false, false, none⟩, -- 30 brain.believe
    ⟨false, false, none⟩, -- 31 brain.capture
    ⟨false, false, none⟩, -- 32 brain.checks
    ⟨false, false, none⟩, -- 33 brain.context
    ⟨false, false, none⟩, -- 34 brain.correct
    ⟨false, false, none⟩, -- 35 brain.cue
    ⟨false, false, some [0]⟩, -- 36 brain.dream_claim
    ⟨false, false, some [0]⟩, -- 37 brain.dream_done
    ⟨false, false, none⟩, -- 38 brain.dream_material
    ⟨false, false, none⟩, -- 39 brain.forget
    ⟨false, false, none⟩, -- 40 brain.get
    ⟨false, false, none⟩, -- 41 brain.graph
    ⟨false, false, none⟩, -- 42 brain.handoff
    ⟨false, false, none⟩, -- 43 brain.handoff_remove
    ⟨false, false, none⟩, -- 44 brain.health
    ⟨false, false, none⟩, -- 45 brain.introduce
    ⟨true, false, none⟩, -- 46 brain.job_set
    ⟨false, false, none⟩, -- 47 brain.jobs
    ⟨false, false, none⟩, -- 48 brain.journal
    ⟨false, false, none⟩, -- 49 brain.list
    ⟨false, false, none⟩, -- 50 brain.mail
    ⟨false, false, none⟩, -- 51 brain.maintain
    ⟨false, false, none⟩, -- 52 brain.page
    ⟨true, false, none⟩, -- 53 brain.person_rule
    ⟨false, false, none⟩, -- 54 brain.recall
    ⟨false, false, none⟩, -- 55 brain.reflect
    ⟨false, false, none⟩, -- 56 brain.shown
    ⟨false, false, none⟩, -- 57 brain.summary
    ⟨true, false, none⟩, -- 58 brain.unfenced
    ⟨false, false, none⟩, -- 59 brain.upkeep
    ⟨false, false, none⟩, -- 60 brain.wake
    ⟨false, false, none⟩, -- 61 ci.carry
    ⟨false, false, none⟩, -- 62 ci.passed
    ⟨false, false, none⟩, -- 63 dashboard.summary
    ⟨false, false, none⟩, -- 64 decision.list
    ⟨false, false, none⟩, -- 65 duplicates.list
    ⟨false, false, none⟩, -- 66 game.hello
    ⟨false, false, none⟩, -- 67 gate.apply
    ⟨false, false, none⟩, -- 68 gate.audit
    ⟨false, false, none⟩, -- 69 gate.define
    ⟨false, false, none⟩, -- 70 gate.finish
    ⟨false, false, none⟩, -- 71 gate.from_branch
    ⟨false, false, none⟩, -- 72 gate.get
    ⟨false, false, none⟩, -- 73 gate.library
    ⟨false, false, none⟩, -- 74 gate.list
    ⟨false, false, none⟩, -- 75 gate.plan
    ⟨false, false, none⟩, -- 76 gate.preview
    ⟨false, false, none⟩, -- 77 gate.report
    ⟨false, false, none⟩, -- 78 gate.reports
    ⟨false, false, none⟩, -- 79 gate.retire
    ⟨false, false, none⟩, -- 80 gate.reuse
    ⟨false, false, none⟩, -- 81 gate.skill
    ⟨false, false, none⟩, -- 82 gate.source
    ⟨false, false, none⟩, -- 83 gate.sources
    ⟨false, false, none⟩, -- 84 gate.withdraw
    ⟨false, false, none⟩, -- 85 harness.metrics
    ⟨false, false, none⟩, -- 86 identity.create
    ⟨false, false, none⟩, -- 87 identity.get
    ⟨false, false, none⟩, -- 88 identity.link
    ⟨false, false, none⟩, -- 89 identity.list
    ⟨false, false, none⟩, -- 90 identity.merge
    ⟨false, false, none⟩, -- 91 identity.move
    ⟨false, false, none⟩, -- 92 identity.update
    ⟨false, false, none⟩, -- 93 intent.ask
    ⟨false, false, none⟩, -- 94 intent.changes
    ⟨false, false, none⟩, -- 95 intent.claim
    ⟨false, false, none⟩, -- 96 intent.create
    ⟨false, false, none⟩, -- 97 intent.decide
    ⟨false, false, none⟩, -- 98 intent.delegate
    ⟨false, false, none⟩, -- 99 intent.get
    ⟨false, false, none⟩, -- 100 intent.heartbeat
    ⟨false, false, none⟩, -- 101 intent.inbox
    ⟨false, false, none⟩, -- 102 intent.list
    ⟨false, false, none⟩, -- 103 intent.live
    ⟨false, false, none⟩, -- 104 intent.live_claims
    ⟨false, false, none⟩, -- 105 intent.live_gates
    ⟨false, false, none⟩, -- 106 intent.live_prs
    ⟨false, false, none⟩, -- 107 intent.message
    ⟨false, false, none⟩, -- 108 intent.move
    ⟨false, false, none⟩, -- 109 intent.needs
    ⟨false, false, none⟩, -- 110 intent.overlaps
    ⟨false, false, none⟩, -- 111 intent.pr
    ⟨false, false, none⟩, -- 112 intent.pr_status
    ⟨false, false, none⟩, -- 113 intent.progress
    ⟨false, false, none⟩, -- 114 intent.queue
    ⟨false, false, none⟩, -- 115 intent.release
    ⟨false, false, none⟩, -- 116 intent.require
    ⟨false, false, none⟩, -- 117 intent.update
    ⟨false, false, none⟩, -- 118 intent.waits
    ⟨false, false, none⟩, -- 119 job.actors
    ⟨false, false, none⟩, -- 120 job.pr_facts
    ⟨false, false, none⟩, -- 121 job.reconcile
    ⟨false, false, none⟩, -- 122 job.watch
    ⟨false, false, none⟩, -- 123 maia.chat
    ⟨false, false, none⟩, -- 124 maia.history
    ⟨false, false, none⟩, -- 125 mail.code
    ⟨false, false, none⟩, -- 126 mail.flows
    ⟨true, false, none⟩, -- 127 mail.get
    ⟨true, false, none⟩, -- 128 mail.list
    ⟨false, false, none⟩, -- 129 mcp.use
    ⟨false, false, none⟩, -- 130 members.list
    ⟨true, true, none⟩, -- 131 members.role_challenge
    ⟨true, true, none⟩, -- 132 members.set_role
    ⟨false, false, none⟩, -- 133 onboarding.invite
    ⟨false, false, none⟩, -- 134 onboarding.invite.self
    ⟨false, false, none⟩, -- 135 onboarding.invite.without_citizenship
    ⟨false, false, none⟩, -- 136 onboarding.status
    ⟨true, false, none⟩, -- 137 outside.unfenced
    ⟨false, false, none⟩, -- 138 pipeline.health
    ⟨false, false, none⟩, -- 139 pipeline.pr
    ⟨false, false, none⟩, -- 140 ref.add
    ⟨false, false, none⟩, -- 141 ref.remove
    ⟨true, false, none⟩, -- 142 release.challenge
    ⟨false, false, none⟩, -- 143 release.pending
    ⟨false, false, none⟩, -- 144 release.recheck
    ⟨true, false, none⟩, -- 145 release.sign
    ⟨false, false, none⟩, -- 146 release.status
    ⟨false, false, none⟩, -- 147 rules.get
    ⟨false, false, none⟩, -- 148 runtime.report
    ⟨false, false, none⟩, -- 149 stage.report
    ⟨false, false, none⟩, -- 150 state.advance
    ⟨false, false, none⟩, -- 151 state.candidates
    ⟨false, false, none⟩, -- 152 state.last_green
    ⟨false, false, none⟩, -- 153 state.merged
    ⟨false, false, none⟩, -- 154 state.propose
    ⟨false, false, none⟩, -- 155 state.queue
    ⟨false, false, none⟩, -- 156 state.red
    ⟨false, false, none⟩, -- 157 state.red_train
    ⟨false, false, none⟩, -- 158 state.sync
    ⟨false, false, none⟩, -- 159 storage.test_upload
    ⟨true, false, none⟩, -- 160 stories.approve
    ⟨false, false, none⟩, -- 161 stories.cancel
    ⟨false, false, none⟩, -- 162 stories.create_story
    ⟨false, false, none⟩, -- 163 stories.destinations
    ⟨false, false, none⟩, -- 164 stories.draft
    ⟨false, false, none⟩, -- 165 stories.drop
    ⟨false, false, none⟩, -- 166 stories.edit
    ⟨false, false, none⟩, -- 167 stories.publish
    ⟨false, false, none⟩, -- 168 stories.reconcile
    ⟨false, false, none⟩, -- 169 stories.reschedule
    ⟨false, false, none⟩, -- 170 stories.stories
    ⟨false, false, none⟩, -- 171 stories.story
    ⟨false, false, none⟩, -- 172 stories.submit
    ⟨false, false, none⟩, -- 173 stories.update_story
    ⟨false, false, none⟩, -- 174 todo.add
    ⟨false, false, none⟩, -- 175 todo.remove
    ⟨false, false, none⟩, -- 176 todo.update
    ⟨false, false, none⟩, -- 177 trace.append
    ⟨false, false, none⟩, -- 178 trace.of
    ⟨false, false, none⟩, -- 179 village.join
    ⟨false, false, none⟩, -- 180 voice.use
    ⟨false, false, none⟩, -- 181 webhook.github
    ⟨false, false, none⟩, -- 182 webhook.polar
    ⟨false, false, none⟩, -- 183 webhook.postmark
    ⟨false, false, none⟩, -- 184 webhook.postmark_inbound
    ⟨false, false, none⟩ -- 185 webhook.zernio
  ]
  groups := [
    ⟨false, [], [5, 15, 16, 17, 18, 19, 21, 23, 66, 133, 136, 179]⟩, -- 0 traveler
    ⟨false, [0], [0, 1, 2, 3, 4, 6, 7, 8, 9, 10, 11, 12, 13, 20, 22, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 44, 45, 46, 47, 48, 49, 50, 51, 52, 53, 54, 55, 56, 57, 58, 59, 60, 63, 64, 65, 68, 69, 71, 72, 73, 74, 76, 79, 81, 84, 85, 86, 87, 88, 89, 90, 91, 92, 93, 94, 95, 96, 97, 98, 99, 100, 101, 102, 103, 104, 105, 106, 107, 108, 109, 110, 111, 112, 113, 114, 115, 116, 117, 118, 123, 124, 126, 127, 128, 129, 130, 131, 132, 134, 135, 137, 138, 140, 141, 142, 143, 144, 145, 147, 159, 160, 161, 162, 163, 164, 165, 166, 167, 168, 169, 170, 171, 172, 173, 174, 175, 176, 177, 178, 180]⟩, -- 1 admin
    ⟨true, [], [6, 7, 8, 9, 10, 11, 12, 13, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 44, 45, 46, 47, 48, 49, 50, 51, 52, 54, 55, 56, 57, 59, 60, 63, 72, 73, 74, 86, 87, 88, 89, 90, 91, 92, 93, 94, 95, 96, 97, 98, 99, 100, 101, 102, 103, 104, 105, 106, 107, 108, 109, 110, 111, 112, 113, 114, 115, 116, 117, 118, 147, 174, 175, 176, 177, 178]⟩, -- 2 avenmaia
    ⟨false, [], [61, 67, 70, 75, 77, 78, 80, 82, 83, 148, 149, 150, 151, 152, 153, 154, 155, 156, 157, 158]⟩, -- 3 ci-gates
    ⟨false, [], [62]⟩, -- 4 ci-workflow
    ⟨false, [], [14, 24]⟩, -- 5 billing-runner
    ⟨false, [], [181]⟩, -- 6 webhook-github
    ⟨false, [], [182]⟩, -- 7 webhook-polar
    ⟨false, [], [183, 184]⟩, -- 8 webhook-postmark
    ⟨false, [], [185]⟩, -- 9 webhook-zernio
    ⟨false, [], [119, 120, 121, 122]⟩, -- 10 system-schedule
    ⟨false, [], [125]⟩, -- 11 system-accounts
    ⟨false, [], [146]⟩, -- 12 system-release
    ⟨false, [], [139]⟩ -- 13 system-prs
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
    766247770433042430500846743852632117483286205186408480, -- 0 traveler
    3064990351247871042855642514663072160619038654983028735, -- 1 admin
    742302527785320878020183324223336508790438474956160960, -- 2 avenmaia
    730394006742274969131594053358019760982545399808, -- 3 ci-gates
    4611686018427387904, -- 4 ci-workflow
    16793600, -- 5 billing-runner
    3064991081731777716716694054300618367237478244367204352, -- 6 webhook-github
    6129982163463555433433388108601236734474956488734408704, -- 7 webhook-polar
    36779892980781332600600328651607420406849738932406452224, -- 8 webhook-postmark
    49039857307708443467467104868809893875799651909875269632, -- 9 webhook-zernio
    9969209968386869046778552952102584320, -- 10 system-schedule
    42535295865117307932921825928971026432, -- 11 system-accounts
    89202980794122492566142873090593446023921664, -- 12 system-release
    696898287454081973172991196020261297061888 -- 13 system-prs
]

/-- How many capabilities are declared: indexes below this one. -/
def declared : Nat := 186

/-- What the TypeScript authorize allowed each principal kind: bit i for capability i. -/
def allowedByTypescript : List (Principal × Nat) := [
    (⟨some 0, false, none⟩, 3064990351247871042855642514663072160619038448824598527), -- 149 allowed: admin, person
    (⟨some 0, true, some 0⟩, 3064988889695874133483810404485672514073757666097741823), -- 140 allowed: admin, agent Claude
    (⟨some 0, true, some 1⟩, 742302527785320878020183324223336508790367900053553088), -- 78 allowed: admin, agent avenMAIA
    (⟨some 0, true, none⟩, 3064988889695874133483810404485672514073757459939311615), -- 138 allowed: admin, agent Some Other Agent
    (⟨some 0, true, none⟩, 3064988889695874133483810404485672514073757459939311615), -- 138 allowed: admin, agent with no client
    (⟨some 1, false, none⟩, 766247770433042430500846743852632117483286205186408480), -- 12 allowed: traveler, person
    (⟨some 1, true, some 0⟩, 766247770433042430500846743852632117483286205186408480), -- 12 allowed: traveler, agent Claude
    (⟨some 1, true, some 1⟩, 0), -- 0 allowed: traveler, agent avenMAIA
    (⟨some 1, true, none⟩, 766247770433042430500846743852632117483286205186408480), -- 12 allowed: traveler, agent Some Other Agent
    (⟨some 1, true, none⟩, 766247770433042430500846743852632117483286205186408480), -- 12 allowed: traveler, agent with no client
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
