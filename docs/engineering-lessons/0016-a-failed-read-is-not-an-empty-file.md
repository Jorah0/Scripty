# 0016: A failed read is not an empty file
Status: proposed
Date: 2026-12-23
Area: Main process storage (main.js: settings, sound library, scripts)
Observed failure: found in a review, not reported by a user. When `library.json` or `config.json` could not be read for a moment (a typo, a virus
scanner, a power cut), the reader gave back an empty list or empty settings. The next change wrote that back, and every sound entry, or every API
key and link, was gone without a word.
Root cause: `readJSON(file, default)` answers every failure with the default. The training examples and phrases had been given a careful reader
for exactly this reason; the sound library and the settings, which use the same pattern, had not.
Evidence: test/main.test.js, 'a sound library that cannot be read is an error and is never written over' and 'settings that cannot be read are kept
beside the new ones, and the user is told'. Both fail on the code before the change.
Correction: only a file that does not exist counts as empty. Any other failure is an error for whoever wants to write; damaged settings are first
copied to `config.json.bad-<time>`. In the same review: a window that closed after a failed save, and a project list that remembered a failed read.
Lesson: a value that will be written back must never come from a reader that hides why it failed. When one such reader is fixed, look for its twins
in the same change.
Promoted to: test (test/main.test.js)
Approved by:
