# 0017: Wait for the event, not for the time
Status: proposed
Date: 2026-12-23
Area: Tests and self-check (test/*.test.js, the checks in src/*-ui.js and src/app.js)
Observed failure: on a PC at 100% CPU, verify failed at a different place on each run. One link test failed 8 times out of 8, on the old code as
well as on the new. Earlier, test/live.test.js ran for more than 8 minutes and never ended.
Root cause: checks slept a fixed 5 to 60 ms and then asserted that something had happened. In live.test.js such an assertion failed before the
line that stops the sender, which then went on trying for ever. One audio check compared two equal 1 kHz tones: started one block of 128 samples
apart they are 120 degrees out of phase, and together exactly as loud as one (-12.04 dB).
Evidence: the same two test files run four times each on the old and the new tree, with the same failures; all 79 of their tests pass on the busy PC
after the change.
Correction: wait for the condition with a wide limit, then assert it; stop servers and senders in `afterEach`; use tones of different levels.
`--test-force-exit` was tried as a cure in verify and taken out again: it also turned late errors and servers left open into a pass.
Lesson: a sleep may only prove that something did not happen. When a check fails on a busy PC, run it on the old code before blaming the change, and
fix the check rather than run it again until it passes.
Promoted to: test (test/live.test.js, test/loop.test.js), self-check
Approved by:
