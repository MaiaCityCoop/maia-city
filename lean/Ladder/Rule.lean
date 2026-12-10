/-
I-209: the gate pass rule of api/gates/rule.ts, modelled in Lean and proved.

Values are integers here. The safety facts below use only the order (≤, <, min, max), so they
say the same of the numbers the judge holds. The differential test (scripts/lean.ts) keeps this
model equal to the TypeScript on generated cases.

The tolerance of limitFor is folded into the baseline: `limitFor r (some b)` takes the baseline
already widened by its tolerance. Every fact below holds for any such value.

Proved:
- judge_within_rule: a value the judge passes is one the rule itself accepts, whatever the
  baseline. A baseline only tightens the limit, never past the rule's target (G-2).
- ratchet_tightens: a baseline that moves (an improving value) only narrows what passes.
- not_looser_sound: when isLooser says a new rule is not looser, the new rule accepts no value
  the old one rejected (gate.define's check that a version never loosens).
- exact_holds_target: an exact rule is held to its target alone.

Left out on purpose: that isLooser never raises a false alarm. A false alarm only refuses a
change, and over integers it is not even true ('<= 9' and '< 10' accept the same integers).
-/
namespace Ladder

inductive Op where
  | le | lt | ge | gt | eq
  deriving DecidableEq, Repr

structure Rule where
  op : Op
  target : Int
  deriving DecidableEq, Repr

inductive Dir where
  | lower | higher | exact
  deriving DecidableEq, Repr

/-- Which way is stricter: lower values for <= and <, higher for >= and >, none for ==. -/
def direction : Op → Dir
  | .le => .lower
  | .lt => .lower
  | .ge => .higher
  | .gt => .higher
  | .eq => .exact

/-- `compare value op limit` -/
def compare (v : Int) : Op → Int → Bool
  | .le, l => decide (v ≤ l)
  | .lt, l => decide (v < l)
  | .ge, l => decide (v ≥ l)
  | .gt, l => decide (v > l)
  | .eq, l => decide (v = l)

/-- The value a measurement is held to: the rule's target, tightened by the baseline. -/
def limitFor (r : Rule) : Option Int → Int
  | none => r.target
  | some b =>
    match direction r.op with
    | .lower => if b < r.target then b else r.target
    | .higher => if b > r.target then b else r.target
    | .exact => r.target

/-- I-207: a strict rule held to its baseline must still accept the baseline it reached. -/
def judgeOp (r : Rule) (limit : Int) : Op :=
  if limit = r.target then r.op
  else match r.op with
    | .lt => .le
    | .gt => .ge
    | o => o

/-- judgeValue's pass. -/
def judge (r : Rule) (v : Int) (b : Option Int) : Bool :=
  compare v (judgeOp r (limitFor r b)) (limitFor r b)

/-- True if `v` is strictly better than the baseline in the rule's direction. -/
def improves (r : Rule) (v : Int) : Option Int → Bool
  | none => direction r.op != .exact
  | some b =>
    match direction r.op with
    | .lower => decide (v < b)
    | .higher => decide (v > b)
    | .exact => false

/-- True if `next` would accept something `prev` rejects: a looser rule. -/
def isLooser (next prev : Rule) : Bool :=
  if next.op = .eq then !(compare next.target prev.op prev.target)
  else if direction prev.op ≠ direction next.op then true
  else
    match direction prev.op with
    | .lower =>
      decide (next.target > prev.target ∨
        (next.target = prev.target ∧ prev.op = .lt ∧ next.op = .le))
    | .higher =>
      decide (next.target < prev.target ∨
        (next.target = prev.target ∧ prev.op = .gt ∧ next.op = .ge))
    | .exact => decide (next.target ≠ prev.target)

theorem judge_within_rule (r : Rule) (v : Int) (b : Option Int)
    (h : judge r v b = true) : compare v r.op r.target = true := by
  obtain ⟨o, t⟩ := r
  cases b with
  | none => cases o <;> simp_all [judge, judgeOp, limitFor, compare]
  | some b =>
    cases o <;> simp only [judge, judgeOp, limitFor, direction] at h <;>
      (repeat' split at h) <;> simp_all [compare] <;> omega

theorem ratchet_tightens (r : Rule) (old new v : Int)
    (hi : improves r new (some old) = true) (h : judge r v (some new) = true) :
    judge r v (some old) = true := by
  obtain ⟨o, t⟩ := r
  cases o <;> simp only [improves, judge, judgeOp, limitFor, direction] at hi h ⊢ <;>
    (repeat' split at h) <;> (repeat' split) <;> simp_all [compare] <;> omega

theorem not_looser_sound (n p : Rule) (v : Int)
    (h : isLooser n p = false) (hv : compare v n.op n.target = true) :
    compare v p.op p.target = true := by
  obtain ⟨no, nt⟩ := n
  obtain ⟨po, pt⟩ := p
  cases no <;> cases po <;> simp_all [isLooser, compare, direction] <;> omega

theorem exact_holds_target (t : Int) (b : Option Int) : limitFor ⟨.eq, t⟩ b = t := by
  cases b <;> rfl

end Ladder
