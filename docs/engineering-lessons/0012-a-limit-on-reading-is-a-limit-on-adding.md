# 0012: A limit on reading is a limit on adding
Status: proposed
Date: 2026-12-06
Area: Phrases, your own forms (src/core/phrases.js, src/phrases-ui.js)

Observed failure: none shipped. Before the first commit a review found that adding your own forms in the Phrases tab had no limit, while reading
them back from the settings kept only the first 50. The next save after a reload would have written those 50 back, deleting form 51 and later
without the user asking.
Root cause: the limit lived only in the function that cleans what is read (`cleanForms`), and the add action never asked it. Nothing tested more
than 50 forms through the window.
Evidence: from reading the code (review); unit tests for `cleanForms` passed with the bug in place.
Correction: one constant, `Phrases.MAX_OWN`, used by both: `cleanForms` keeps that many, and Add refuses the next one, saying so and keeping what was
typed. The self-check adds form 50 (accepted) and refuses form 51 (lesson 0005).
Lesson: wherever stored data is cut to a limit when read, the action that adds to it must refuse past the same limit, from the same constant;
otherwise the cut is a silent delete.
Promoted to: test (app self-check, test/phrases.test.js)
Approved by:
