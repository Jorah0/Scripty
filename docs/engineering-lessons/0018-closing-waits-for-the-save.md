# 0018: Closing waits for the save, not for the clock
Status: proposed
Date: 2026-12-23
Area: closing the window (main.js, `flush` in src/app.js)

Observed failure: found in review of `--quit`, before it was released. With a script file that could not be replaced, `--quit` closed Scripty with
exit code 0 and the last words were gone. The same with a window that was busy for longer than 2.5 s.
Root cause: the closing window asked for a save and then went whatever the answer was: `flush()` always said true, a timer closed it after 2.5 s, and a
second request to close while the first was saving went straight through.
Evidence: test/main.test.js "closing never loses writing" and two self-check lines, each seen failing first; the same runs in the real app.
Correction: it closes when the text is saved, when the page has crashed, or when a person chooses "Close without saving".
Lesson: a step that protects someone's work reports whether it worked, and the step that destroys the work waits for that answer. A timeout is not a yes.
Promoted to: test (test/main.test.js, app self-check)
Approved by:
