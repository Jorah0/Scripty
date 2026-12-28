# Engineering lessons

Reviewed lessons from real mistakes in this repository: the "verified learning" layer of the engineering loop. A lesson
is here only when the failure was reproduced, fixed, and protected by a test, a hook or a rule. One-off details stay in
the commit or issue; nothing here comes from a guess.

## The rule: evidence before permanence

1. **Capture** what failed and how it was detected (test name, command output).
2. **Find the root cause**, not the first guess.
3. **Fix the code and add the regression test first.** Never change instructions to make up for a software defect.
4. **Ask if it generalises.** A lesson must be accurate, reusable, non-sensitive and not in conflict with another rule.
5. **Promote it to the narrowest layer that enforces it**: test or CI gate > hook / permission > CLAUDE.md or
   `.claude/rules/` > skill > agent definition > this file alone.
6. **Review**: a lesson is `proposed` until a person accepts it (status `adopted`). An AI may draft one; it never
   adopts one.
7. **Prune**: when the code changes so a lesson no longer holds, mark it `retired` (keep the file: the history matters).

Never put keys, passwords, cookies, personal data or real mail in a lesson.

## Template

Copy to `NNNN-short-title.md`:

```markdown
# NNNN: <short title>
Status: proposed | adopted | retired
Date: YYYY-MM-DD
Area: <module / workflow>

Observed failure: what happened and how it was detected.
Root cause: the verified cause.
Evidence: reproduction, test names, command output.
Correction: the code fix and the regression test.
Lesson: the smallest accurate general rule.
Promoted to: test | hook | rule | skill | agent | ADR | none (and where)
Approved by: <name, when adopted>
```

## Index

| # | Lesson | Promoted to | Status |
|---|---|---|---|
| [0001](0001-check-the-built-app.md) | Check the app the user runs, not only the source | rule (CLAUDE.md, scripty-reviewer) | adopted |
| [0002](0002-measure-audio-at-the-output.md) | Measure audio where it is heard | test (app self-check, test/wav.test.js) | adopted |
| [0003](0003-a-mutation-run-needs-a-green-baseline.md) | A test that fails anyway proves nothing | rule (scripty-reviewer) | adopted |
| [0004](0004-never-send-the-secret-to-prove-it.md) | A proof before the secret does not protect the secret | test (test/routelink.test.js) | adopted |
| [0005](0005-a-refusal-needs-an-accepted-control.md) | A test that something is refused needs a twin that is accepted | test (test/routelink.test.js, test/routing.test.js) | adopted |
| [0006](0006-write-only-what-you-own.md) | Work that ends late writes only its own part | test (app self-check, test/aiapps.test.js) | proposed |
| [0007](0007-cancel-covers-every-step.md) | Cancel covers every step, not only the wait | test (test/chatgpt.test.js, app self-check) | proposed |
| [0008](0008-write-to-the-element-not-the-focus.md) | Text goes to the element, never to whatever has the focus | test (app self-check) | proposed |
| [0009](0009-compare-before-merging-rules.md) | Compare old and new line by line before one rule replaces several | test (test/scriptfile.test.js) | proposed |
| [0010](0010-keep-the-key-before-sending-it.md) | Keep the key before sending it, and expect every answer to be lost | test (test/remote.test.js, app self-check, test/android.e2e.js) | proposed |
| [0011](0011-an-override-answers-for-what-it-replaces.md) | An override answers for everything it replaces | test (test/branding.test.js) | proposed |
| [0012](0012-a-limit-on-reading-is-a-limit-on-adding.md) | A limit on reading is a limit on adding | test (app self-check, test/phrases.test.js) | proposed |
| [0013](0013-check-a-promise-with-what-it-promises.md) | Check a promise with what it promises | test (test/scriptsearch.test.js) | proposed |
| [0014](0014-measure-the-follower-on-audio.md) | Measure voice following on audio, not only on word lists | test (test/performing.test.js), benchmark (scripts/follow-bench.js) | proposed |
| [0015](0015-an-idle-pc-throttles-the-self-check.md) | An idle PC hides the window and throttles the self-check | self-check (main.js runSmoke, selfTest), test (test/main.test.js) | proposed |
| [0016](0016-a-failed-read-is-not-an-empty-file.md) | A failed read is not an empty file | test (test/main.test.js) | proposed |
| [0017](0017-wait-for-the-event-not-for-the-time.md) | Wait for the event, not for the time | test (test/live.test.js, test/loop.test.js), self-check | proposed |
