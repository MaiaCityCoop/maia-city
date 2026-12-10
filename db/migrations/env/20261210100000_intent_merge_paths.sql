-- I-272: the paths a merge touched, as main's runner saw them (git diff HEAD^ HEAD), reported with
-- state.merged. The Proposal reads its risk areas from them; NULL means none was reported.
ALTER TABLE intent ADD COLUMN merge_paths text[];
