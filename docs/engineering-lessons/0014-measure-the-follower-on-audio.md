# 0014: Measure voice following on audio, not only on word lists
Status: proposed
Date: 2026-12-21
Area: Voice following (src/core/follow.js, src/core/ear.js)

Observed failure: the reader stood still on the last line of a script that ended with `Goodnight.` The recognizer wrote `good night`, two
words, and the follower matched neither against the one script word, so the line never counted as said. Every follower test passed: they
feed the follower word lists that are already split the way the script is.
Root cause: the follower compared one heard word with one script word. A speech recognizer splits and joins compounds (goodnight, someday,
any more) differently from the script's author, and no test used a recognizer's output.
Evidence: `node scripts/follow-bench.js` (a Windows voice reads a script, the app's recognizer settings hear it). Before: 1 word missed in 4 of 5
readings, end 137/138. After: 0 missed, 138/138, lag unchanged (p50 0.43 s, p90 about 0.6 s). The new unit test failed on the old code.
Correction: a heard word that is the next two script words joined, or two heard words that are the next script word, move the place. A review then found that the first version recursed for ever on a script word with no letters (a `____` blank); a test covers that too.
Lesson: a stage that takes another program's output is tested on that program's real output; a hand-made input repeats our own idea of it.
Run the benchmark before and after a change to following and compare.
Promoted to: test (test/performing.test.js), benchmark (scripts/follow-bench.js)
Approved by:
