# 0009: Compare old and new line by line before one rule replaces several
Status: proposed
Date: 2026-11-30
Area: src/core/scriptkit.js, src/core/scriptfile.js

Observed failure: Four copies of the speaker and heading rules became one. Spoken lines such as "Cut it out." were then skipped, and times became names.
Root cause: The copies were not equal. The one that was kept had faults the others did not, and only new inputs were tested.
Evidence: A review reproduced each case against HEAD. 405 ordinary lines, old against new, then differed in four, all corrections.
Correction: The shared rule was fixed, with tests for ordinary English lines and 308 export and import round trips (test/scriptfile.test.js).
Lesson: Before several rules become one, run old and new over realistic input and explain every difference.
Promoted to: test (test/scriptfile.test.js)
Approved by: (the owner, when adopted)
