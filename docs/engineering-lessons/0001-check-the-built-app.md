# 0001: Check the app the user runs, not only the source
Status: adopted
Date: 2026-11-29
Area: build

Observed failure: A fixed error was reported done, but the user still hit it: their exe predated the fix and a rebuild was stuck on the locked file.
Root cause: The build was never part of "done"; the rebuild compares against when a build ended, so edits during a build can be missed.
Evidence: Running exe dated 2026-11-25 without the fix; the same request succeeded with the new build.
Correction: Rebuilt with the app closed and compared the packaged files with the tree.
Lesson: Say a change is in the app only after comparing the packaged files with the source.
Promoted to: rule (CLAUDE.md, scripty-reviewer)
Approved by: Jorah (2026-11-29)
