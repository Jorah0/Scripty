# 0005: A test that something is refused needs a twin that is accepted
Status: proposed
Date: 2026-11-30
Area: test/

Observed failure: Tests passed that bad sounds were refused; a valid sound was refused in the same place, because the link was already offline.
Root cause: Nothing in those tests showed that the same request succeeds when only the bad part is made good.
Evidence: A review ran 44 deliberate breakages; 28 survived, among them the WAV, length and size checks. A valid WAV was rejected there 3 of 3 times.
Correction: Each refusal runs where the good version is accepted (an open connection, a control assertion). The breakages were repeated and caught.
Lesson: Beside every "is refused", assert that the same thing with only the fault removed is accepted.
Promoted to: test (test/routelink.test.js, test/routing.test.js)
Approved by: (the owner, when adopted)
