# 0006: Work that ends late writes only its own part
Status: proposed
Date: 2026-11-30
Area: src/app.js, src/core/aiapps.js

Observed failure: A run that ended after its script was closed saved the whole script as it was when the run began, over newer text.
Root cause: The finished work held the whole object, so saving its result also saved everything else it remembered.
Evidence: The self-check failed on it; a first fix covered only the script being open, and a review found the same loss with it closed.
Correction: Main adds the one run to the file as it is now (`addRun`); a save of an older copy cannot drop it. Self-check and test/aiapps.test.js.
Lesson: Work that ends late writes only what it made, into the current state, never an object it took a copy of.
Promoted to: test (app self-check, test/aiapps.test.js)
Approved by: (the owner, when adopted)
