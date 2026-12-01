# 0010: Keep the key before sending it, and expect every answer to be lost
Status: proposed
Date: 2026-12-01
Area: Remote Link (src/remote/remote.js, src/core/remote.js, the Android app)

Observed failure: in 1 of 5 runs of the Android end-to-end test the phone showed the pairing page although the PC listed it as linked.
Root cause: the phone's key existed only in the answer to its pairing request. Android recreates the app about two seconds after the first
start on a fresh install (and for dark mode or text size), which dropped that answer. The old page was never destroyed, and the recreated
app opened the used link again, which counted as guessing the code.
Evidence: a logging proxy on the emulator held the answer while the app was recreated: POST /api/pair 200, then 403 and no key. Afterwards the
same sequence ends in one link and one connection. An independent review then showed that a key made by the phone let an unlinked phone keep
an open connection (linking again gave it a new id); reproduced and fixed before it was committed.
Correction: the phone makes and stores its key before sending it, and asks whether it is linked when the answer is missing. A used link is not
tried again. The same key keeps the same device id. The old page is destroyed. Tests: test/remote.test.js, the app self-check (remote), and
two steps in test/android.e2e.js that fail without the fix.
Lesson: whatever a client must not lose is stored by the client before the request that makes it valid, and a repeat of that request is the
same thing again, not a second one.
Promoted to: test (test/remote.test.js, app self-check, test/android.e2e.js)
Approved by:
