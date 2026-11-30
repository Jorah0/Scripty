# 0007: Cancel covers every step, not only the wait
Status: proposed
Date: 2026-11-30
Area: src/core/chatgpt.js, main.js

Observed failure: A sign-in could finish after Cancel or Sign out; Stop during a token renewal sent the request anyway.
Root cause: Cancelling only rejected the step that was being waited for. Once that had passed, nothing looked again.
Evidence: A review traced both paths; the tests cancelled only before the answer came.
Correction: A flag is set and checked after each wait and before anything is kept; the request is registered before its first wait.
Lesson: After every await, ask again whether it is still wanted, and test the cancel in the last step as well as the first.
Promoted to: test (test/chatgpt.test.js, app self-check)
Approved by: (the owner, when adopted)
