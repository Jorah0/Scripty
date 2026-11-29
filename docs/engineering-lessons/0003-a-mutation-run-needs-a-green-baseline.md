# 0003: A test that fails anyway proves nothing
Status: adopted
Date: 2026-11-29
Area: test/

Observed failure: A run of deliberate breakages reported every audio mutation caught; the suite was failing on its own, and with a green baseline 8 of 53 survived.
Root cause: Nothing checked that the tests passed before the code was broken.
Evidence: The same mutation run before and after adding the baseline check.
Correction: Baseline asserted first; each survivor got a targeted test and was then caught.
Lesson: Before trusting a failing test as evidence, see it pass on the unbroken code.
Promoted to: rule (scripty-reviewer)
Approved by: Jorah (2026-11-29)
