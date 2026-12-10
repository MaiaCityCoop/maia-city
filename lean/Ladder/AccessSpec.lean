/-
I-349: the shape of api/access's two files, with names as indexes. lean/Ladder/AccessData.lean
(written by scripts/lean-access.ts) fills it in; lean/Ladder/Access.lean models authorize on it.
-/
namespace Ladder.Access

/-- A declared capability (capabilities.json): `clients` lists agent client indexes. -/
structure Cap where
  humanOnly : Bool
  grantsAccess : Bool
  clients : Option (List Nat)
  deriving DecidableEq, Repr

/-- A group (groups.json): includes are group indexes, grants capability indexes. -/
structure Group where
  agent : Bool
  includes : List Nat
  grants : List Nat
  deriving DecidableEq, Repr

/--
The files: capabilities by index (a granted name nobody declared has an index past the end),
groups by index, each role's groups, and each agent client's own groups (none: its person's).
-/
structure Spec where
  caps : List Cap
  groups : List Group
  roles : List (List Nat)
  clients : List (Option (List Nat))
  deriving Repr

/-- Who asks: a role index (none: no role, an unknown one or 'system'), and the agent client. -/
structure Principal where
  role : Option Nat
  agent : Bool
  client : Option Nat
  deriving DecidableEq, Repr

/-- Membership by Nat.beq, which the kernel computes directly on numerals. -/
def mem (c : Nat) : List Nat → Bool
  | [] => false
  | x :: xs => Nat.beq x c || mem c xs

end Ladder.Access
