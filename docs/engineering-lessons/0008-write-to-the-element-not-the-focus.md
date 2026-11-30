# 0008: Text goes to the element, never to whatever has the focus
Status: proposed
Date: 2026-11-30
Area: src/app.js

Observed failure: An AI result arriving while the user typed on another page went into that field, and not into the script.
Root cause: `replaceRange` focused the editor and used `execCommand`, which writes to the focused element. A hidden editor cannot take the focus.
Evidence: Found by reading the shared function before adding a button that calls it from another page; a review traced every caller.
Correction: `execCommand` only when the editor really has the focus, otherwise `setRangeText` on it. The app self-check types in another page's field meanwhile.
Lesson: A command that acts on the focus is used only after checking what has it.
Promoted to: test (app self-check)
Approved by: (the owner, when adopted)
