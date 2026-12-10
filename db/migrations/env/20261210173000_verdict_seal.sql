-- I-322: the judge seals every verdict it writes (api/gates/seal.ts). Reuse stands only on a row
-- whose seal holds; older rows have none, so their gates are measured once more.
ALTER TABLE verdict ADD COLUMN seal text;
