import Ladder
open Ladder

/-
I-209: the differential test's side in Lean. Each input line is
  <next op> <next target> <prev op> <prev target> <value> <baseline>
and each output line is
  <isLooser next prev> <limitFor next baseline> <judge next value none> <judge next value baseline>
  <improves next value baseline>
with booleans as 0 or 1. scripts/lean.ts asks the TypeScript the same and compares.
-/

def parseOp : String → Option Op
  | "<=" => some .le
  | "<" => some .lt
  | ">=" => some .ge
  | ">" => some .gt
  | "==" => some .eq
  | _ => none

def bit (b : Bool) : String := if b then "1" else "0"

def answer (line : String) : Option String := do
  match line.trim.splitOn " " with
  | [no, nt, po, pt, v, b] =>
    let n : Rule := ⟨← parseOp no, ← nt.toInt?⟩
    let p : Rule := ⟨← parseOp po, ← pt.toInt?⟩
    let v ← v.toInt?
    let b ← b.toInt?
    pure s!"{bit (isLooser n p)} {limitFor n (some b)} {bit (judge n v none)} {bit (judge n v (some b))} {bit (improves n v (some b))}"
  | _ => none

partial def loop (stdin : IO.FS.Stream) (stdout : IO.FS.Stream) : IO Unit := do
  let line ← stdin.getLine
  if line.isEmpty then return
  if line.trim.isEmpty then loop stdin stdout
  else
    match answer line with
    | some a => stdout.putStrLn a
    | none => stdout.putStrLn s!"bad line: {line.trim}"
    loop stdin stdout

def main : IO Unit := do
  loop (← IO.getStdin) (← IO.getStdout)
