# 0015: An idle PC hides the window and throttles the self-check
Status: proposed
Date: 2026-12-22
Area: Self-check (main.js runSmoke, src/app.js selfTest), verify (scripts/verify.py)
Observed failure: `npm run smoke` took 243 s, and how long varied from run to run. A CPU profile showed the window idle for 162 of 175 s.
While nobody touched the PC, Windows counted the window as hidden (`document.visibilityState === 'hidden'`), Chromium ran its timers about once a
second, and ten `sleep(20)` took 9.2 s instead of 0.2 s.
Root cause: the self-check runs for minutes without input in a normal, throttled window. Only reading aloud unthrottles the app (`setAwake`).
Evidence: per-check laps, now printed in the SMOKE line (`ms`). Phrases 45 s -> 1.6 s, clips 25 s -> 4.5 s, the whole smoke 243 s -> 144 s, verify 275 s -> 170 s.
Correction: the self-check's window is never throttled, except during `readerHidden`, which turns throttling back on so that it still proves the
reader unthrottles a hidden window by itself. The first version of the change made that check unable to fail; a review found it, and the unit
test for `win:reading` now asserts the values sent, not only their type. In the same change, `content-visibility` on run cards moved the user's
place on every redraw and also matched `.pill.run`; self-checks now cover both.
Lesson: before speeding up a check, ask which failure it exists to catch and keep that failure reachable. When a timed check is slow, look at the
window's visibility and timer rate before shortening its waits.
Promoted to: self-check (main.js runSmoke, selfTest run-card checks), test (test/main.test.js)
Approved by:
