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
    ⟨false, false, none⟩, -- 14 billing.cancel
    ⟨false, false, none⟩, -- 15 billing.change_plan
    ⟨false, false, none⟩, -- 16 billing.checkout
    ⟨false, false, none⟩, -- 17 billing.invoice
    ⟨false, false, none⟩, -- 18 billing.membership
    ⟨false, false, none⟩, -- 19 billing.order.any
    ⟨false, false, none⟩, -- 20 billing.orders
    ⟨false, false, none⟩, -- 21 billing.reconcile
    ⟨false, false, none⟩, -- 22 billing.resume
    ⟨false, false, none⟩, -- 23 blob.put
    ⟨false, false, none⟩, -- 24 blob.text
    ⟨false, false, none⟩, -- 25 blob.url
    ⟨false, false, none⟩, -- 26 board.live
    ⟨false, false, none⟩, -- 27 brain.belief_correct
    ⟨false, false, none⟩, -- 28 brain.believe
    ⟨false, false, none⟩, -- 29 brain.capture
    ⟨false, false, none⟩, -- 30 brain.checks
    ⟨false, false, none⟩, -- 31 brain.context
    ⟨false, false, none⟩, -- 32 brain.correct
    ⟨false, false, none⟩, -- 33 brain.cue
    ⟨false, false, some [0]⟩, -- 34 brain.dream_claim
    ⟨false, false, some [0]⟩, -- 35 brain.dream_done
    ⟨false, false, none⟩, -- 36 brain.dream_material
    ⟨false, false, none⟩, -- 37 brain.forget
    ⟨false, false, none⟩, -- 38 brain.get
    ⟨false, false, none⟩, -- 39 brain.graph
    ⟨false, false, none⟩, -- 40 brain.handoff
    ⟨false, false, none⟩, -- 41 brain.handoff_remove
    ⟨false, false, none⟩, -- 42 brain.health
    ⟨false, false, none⟩, -- 43 brain.introduce
    ⟨true, false, none⟩, -- 44 brain.job_set
    ⟨false, false, none⟩, -- 45 brain.jobs
    ⟨false, false, none⟩, -- 46 brain.journal
    ⟨false, false, none⟩, -- 47 brain.list
    ⟨false, false, none⟩, -- 48 brain.mail
    ⟨false, false, none⟩, -- 49 brain.maintain
    ⟨false, false, none⟩, -- 50 brain.page
    ⟨true, false, none⟩, -- 51 brain.person_rule
    ⟨false, false, none⟩, -- 52 brain.recall
    ⟨false, false, none⟩, -- 53 brain.reflect
    ⟨false, false, none⟩, -- 54 brain.shown
    ⟨false, false, none⟩, -- 55 brain.summary
    ⟨true, false, none⟩, -- 56 brain.unfenced
    ⟨false, false, none⟩, -- 57 brain.upkeep
    ⟨false, false, none⟩, -- 58 brain.wake
    ⟨false, false, none⟩, -- 59 ci.carry
    ⟨false, false, none⟩, -- 60 ci.passed
    ⟨false, false, none⟩, -- 61 dashboard.summary
    ⟨false, false, none⟩, -- 62 decision.list
    ⟨false, false, none⟩, -- 63 duplicates.list
    ⟨false, false, none⟩, -- 64 game.hello
    ⟨false, false, none⟩, -- 65 gate.apply
    ⟨false, false, none⟩, -- 66 gate.audit
    ⟨false, false, none⟩, -- 67 gate.define
    ⟨false, false, none⟩, -- 68 gate.finish
    ⟨false, false, none⟩, -- 69 gate.from_branch
    ⟨false, false, none⟩, -- 70 gate.get
    ⟨false, false, none⟩, -- 71 gate.library
    ⟨false, false, none⟩, -- 72 gate.list
    ⟨false, false, none⟩, -- 73 gate.plan
    ⟨false, false, none⟩, -- 74 gate.preview
    ⟨false, false, none⟩, -- 75 gate.report
    ⟨false, false, none⟩, -- 76 gate.reports
    ⟨false, false, none⟩, -- 77 gate.retire
    ⟨false, false, none⟩, -- 78 gate.reuse
    ⟨false, false, none⟩, -- 79 gate.skill
    ⟨false, false, none⟩, -- 80 gate.source
    ⟨false, false, none⟩, -- 81 gate.sources
    ⟨false, false, none⟩, -- 82 gate.withdraw
    ⟨false, false, none⟩, -- 83 harness.metrics
    ⟨false, false, none⟩, -- 84 identity.create
    ⟨false, false, none⟩, -- 85 identity.get
    ⟨false, false, none⟩, -- 86 identity.link
    ⟨false, false, none⟩, -- 87 identity.list
    ⟨false, false, none⟩, -- 88 identity.merge
    ⟨false, false, none⟩, -- 89 identity.move
    ⟨false, false, none⟩, -- 90 identity.update
    ⟨false, false, none⟩, -- 91 intent.ask
    ⟨false, false, none⟩, -- 92 intent.changes
    ⟨false, false, none⟩, -- 93 intent.claim
    ⟨false, false, none⟩, -- 94 intent.create
    ⟨false, false, none⟩, -- 95 intent.decide
    ⟨false, false, none⟩, -- 96 intent.delegate
    ⟨false, false, none⟩, -- 97 intent.get
    ⟨false, false, none⟩, -- 98 intent.heartbeat
    ⟨false, false, none⟩, -- 99 intent.inbox
    ⟨false, false, none⟩, -- 100 intent.list
    ⟨false, false, none⟩, -- 101 intent.live
    ⟨false, false, none⟩, -- 102 intent.live_claims
    ⟨false, false, none⟩, -- 103 intent.live_gates
    ⟨false, false, none⟩, -- 104 intent.live_prs
    ⟨false, false, none⟩, -- 105 intent.message
    ⟨false, false, none⟩, -- 106 intent.move
    ⟨false, false, none⟩, -- 107 intent.needs
    ⟨false, false, none⟩, -- 108 intent.overlaps
    ⟨false, false, none⟩, -- 109 intent.pr
    ⟨false, false, none⟩, -- 110 intent.pr_status
    ⟨false, false, none⟩, -- 111 intent.progress
    ⟨false, false, none⟩, -- 112 intent.queue
    ⟨false, false, none⟩, -- 113 intent.release
    ⟨false, false, none⟩, -- 114 intent.require
    ⟨false, false, none⟩, -- 115 intent.update
    ⟨false, false, none⟩, -- 116 intent.waits
    ⟨false, false, none⟩, -- 117 job.actors
    ⟨false, false, none⟩, -- 118 job.pr_facts
    ⟨false, false, none⟩, -- 119 job.reconcile
    ⟨false, false, none⟩, -- 120 job.watch
    ⟨false, false, none⟩, -- 121 maia.chat
    ⟨false, false, none⟩, -- 122 maia.history
    ⟨false, false, none⟩, -- 123 mail.code
    ⟨false, false, none⟩, -- 124 mail.flows
    ⟨true, false, none⟩, -- 125 mail.get
    ⟨true, false, none⟩, -- 126 mail.list
    ⟨false, false, none⟩, -- 127 mcp.use
    ⟨false, false, none⟩, -- 128 members.list
    ⟨true, true, none⟩, -- 129 members.role_challenge
    ⟨true, true, none⟩, -- 130 members.set_role
    ⟨false, false, none⟩, -- 131 onboarding.invite
    ⟨false, false, none⟩, -- 132 onboarding.invite.self
    ⟨false, false, none⟩, -- 133 onboarding.invite.without_citizenship
    ⟨false, false, none⟩, -- 134 onboarding.status
    ⟨true, false, none⟩, -- 135 outside.unfenced
    ⟨false, false, none⟩, -- 136 pipeline.health
    ⟨false, false, none⟩, -- 137 pipeline.pr
    ⟨false, false, none⟩, -- 138 ref.add
    ⟨false, false, none⟩, -- 139 ref.remove
    ⟨true, false, none⟩, -- 140 release.challenge
    ⟨false, false, none⟩, -- 141 release.pending
    ⟨false, false, none⟩, -- 142 release.recheck
    ⟨true, false, none⟩, -- 143 release.sign
    ⟨false, false, none⟩, -- 144 release.status
    ⟨false, false, none⟩, -- 145 rules.get
    ⟨false, false, none⟩, -- 146 runtime.report
    ⟨false, false, none⟩, -- 147 stage.report
    ⟨false, false, none⟩, -- 148 state.advance
    ⟨false, false, none⟩, -- 149 state.candidates
    ⟨false, false, none⟩, -- 150 state.last_green
    ⟨false, false, none⟩, -- 151 state.merged
    ⟨false, false, none⟩, -- 152 state.propose
    ⟨false, false, none⟩, -- 153 state.queue
    ⟨false, false, none⟩, -- 154 state.red
    ⟨false, false, none⟩, -- 155 state.red_train
    ⟨false, false, none⟩, -- 156 state.sync
    ⟨false, false, none⟩, -- 157 storage.test_upload
    ⟨true, false, none⟩, -- 158 stories.approve
    ⟨false, false, none⟩, -- 159 stories.cancel
    ⟨false, false, none⟩, -- 160 stories.create_story
    ⟨false, false, none⟩, -- 161 stories.destinations
    ⟨false, false, none⟩, -- 162 stories.draft
    ⟨false, false, none⟩, -- 163 stories.drop
    ⟨false, false, none⟩, -- 164 stories.edit
    ⟨false, false, none⟩, -- 165 stories.publish
    ⟨false, false, none⟩, -- 166 stories.reconcile
    ⟨false, false, none⟩, -- 167 stories.reschedule
    ⟨false, false, none⟩, -- 168 stories.stories
    ⟨false, false, none⟩, -- 169 stories.story
    ⟨false, false, none⟩, -- 170 stories.submit
    ⟨false, false, none⟩, -- 171 stories.update_story
    ⟨false, false, none⟩, -- 172 todo.add
    ⟨false, false, none⟩, -- 173 todo.remove
    ⟨false, false, none⟩, -- 174 todo.update
    ⟨false, false, none⟩, -- 175 trace.append
    ⟨false, false, none⟩, -- 176 trace.of
    ⟨false, false, none⟩, -- 177 village.join
    ⟨false, false, none⟩, -- 178 voice.use
    ⟨false, false, none⟩, -- 179 webhook.github
    ⟨false, false, none⟩, -- 180 webhook.polar
    ⟨false, false, none⟩, -- 181 webhook.postmark
    ⟨false, false, none⟩, -- 182 webhook.postmark_inbound
    ⟨false, false, none⟩ -- 183 webhook.zernio
  ]
  groups := [
    ⟨false, [], [5, 14, 15, 16, 17, 18, 20, 22, 64, 131, 134, 177]⟩, -- 0 traveler
    ⟨false, [0], [0, 1, 2, 3, 4, 6, 7, 8, 9, 10, 11, 12, 13, 19, 21, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 44, 45, 46, 47, 48, 49, 50, 51, 52, 53, 54, 55, 56, 57, 58, 61, 62, 63, 66, 67, 69, 70, 71, 72, 74, 77, 79, 82, 83, 84, 85, 86, 87, 88, 89, 90, 91, 92, 93, 94, 95, 96, 97, 98, 99, 100, 101, 102, 103, 104, 105, 106, 107, 108, 109, 110, 111, 112, 113, 114, 115, 116, 121, 122, 124, 125, 126, 127, 128, 129, 130, 132, 133, 135, 136, 138, 139, 140, 141, 142, 143, 145, 157, 158, 159, 160, 161, 162, 163, 164, 165, 166, 167, 168, 169, 170, 171, 172, 173, 174, 175, 176, 178]⟩, -- 1 admin
    ⟨true, [], [6, 7, 8, 9, 10, 11, 12, 13, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 44, 45, 46, 47, 48, 49, 50, 52, 53, 54, 55, 57, 58, 61, 70, 71, 72, 84, 85, 86, 87, 88, 89, 90, 91, 92, 93, 94, 95, 96, 97, 98, 99, 100, 101, 102, 103, 104, 105, 106, 107, 108, 109, 110, 111, 112, 113, 114, 115, 116, 145, 172, 173, 174, 175, 176]⟩, -- 2 avenmaia
    ⟨false, [], [68, 73, 75, 76, 78, 80, 81]⟩, -- 3 ci-pr
    ⟨false, [3], [153]⟩, -- 4 ci-queue
    ⟨false, [3], [147, 156]⟩, -- 5 ci-push
    ⟨false, [5], [65, 150, 151, 154]⟩, -- 6 ci-main
    ⟨false, [5], [59, 146, 148, 149, 152, 155]⟩, -- 7 ci-next
    ⟨false, [5], [148, 149]⟩, -- 8 ci-live
    ⟨false, [], [60]⟩, -- 9 ci-workflow
    ⟨false, [], [179]⟩, -- 10 webhook-github
    ⟨false, [], [180]⟩, -- 11 webhook-polar
    ⟨false, [], [181, 182]⟩, -- 12 webhook-postmark
    ⟨false, [], [183]⟩, -- 13 webhook-zernio
    ⟨false, [], [117, 118, 119, 120]⟩, -- 14 system-schedule
    ⟨false, [], [123]⟩, -- 15 system-accounts
    ⟨false, [], [144]⟩, -- 16 system-release
    ⟨false, [], [137]⟩ -- 17 system-prs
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
    191561942608260607625211685963158029370821551299477536, -- 0 traveler
    766247587811967760713910628665768040154759663749955583, -- 1 admin
    185575631946330219505045831055834127197609618739052480, -- 2 avenmaia
    4052085590207334946177024, -- 3 ci-pr
    11417981541647679048470339841186168426008150016, -- 4 ci-queue
    91522258294769677372866639876539082955489804288, -- 5 ci-push
    118639964456182915112974073332972978694181093376, -- 6 ci-main
    144062813982507825494324792127475083415883087872, -- 7 ci-next
    92592694064299147283660354353626204307776864256, -- 8 ci-live
    1152921504606846976, -- 9 ci-workflow
    766247770432944429179173513575154591809369561091801088, -- 10 webhook-github
    1532495540865888858358347027150309183618739122183602176, -- 11 webhook-polar
    9194973245195333150150082162901855101712434733101613056, -- 12 webhook-postmark
    12259964326927110866866776217202473468949912977468817408, -- 13 webhook-zernio
    2492302492096717261694638238025646080, -- 14 system-schedule
    10633823966279326983230456482242756608, -- 15 system-accounts
    22300745198530623141535718272648361505980416, -- 16 system-release
    174224571863520493293247799005065324265472 -- 17 system-prs
]

/-- How many capabilities are declared: indexes below this one. -/
def declared : Nat := 184

/-- What the TypeScript authorize allowed each principal kind: bit i for capability i. -/
def allowedByTypescript : List (Principal × Nat) := [
    (⟨some 0, false, none⟩, 766247587811967760713910628665768040154759612210348031), -- 149 allowed: admin, person
    (⟨some 0, true, some 0⟩, 766247222423968533370952601121418128518439416528633855), -- 140 allowed: admin, agent Claude
    (⟨some 0, true, some 1⟩, 185575631946330219505045831055834127197591975013400512), -- 78 allowed: admin, agent avenMAIA
    (⟨some 0, true, none⟩, 766247222423968533370952601121418128518439364989026303), -- 138 allowed: admin, agent Some Other Agent
    (⟨some 0, true, none⟩, 766247222423968533370952601121418128518439364989026303), -- 138 allowed: admin, agent with no client
    (⟨some 1, false, none⟩, 191561942608260607625211685963158029370821551299477536), -- 12 allowed: traveler, person
    (⟨some 1, true, some 0⟩, 191561942608260607625211685963158029370821551299477536), -- 12 allowed: traveler, agent Claude
    (⟨some 1, true, some 1⟩, 0), -- 0 allowed: traveler, agent avenMAIA
    (⟨some 1, true, none⟩, 191561942608260607625211685963158029370821551299477536), -- 12 allowed: traveler, agent Some Other Agent
    (⟨some 1, true, none⟩, 191561942608260607625211685963158029370821551299477536), -- 12 allowed: traveler, agent with no client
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
