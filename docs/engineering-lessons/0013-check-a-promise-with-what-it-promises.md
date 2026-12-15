# 0013: Check a promise with what it promises
Status: proposed
Date: 2026-12-14
Area: Find scripts, the scan for sounds (src/core/scriptsearch.js)

Observed failure: none shipped. The scan promised never to change an author's words, and its test passed. A review then found that
`Good girl. *Come closer to the fire.* Rest now.` lost its middle sentence to a sound label, `My heart skipped a *beat*.` lost a word to a pause,
and `WREN (knocks)` was no longer a speaker.
Root cause: the scan took out anything that looked like a direction unless a guard said no, and one branch ran before the guards. The test only
checked that what was taken out stood in brackets or stars: it repeated the code's own idea of a direction.
Evidence: those inputs, run before and after; the new test failed on the old code.
Correction: a text is taken out only when it can be nothing else (in brackets at the start of a sentence, or alone on its line); anything else
stays and gets its cue after it. The test compares what is spoken, and by whom, before and after, on those inputs and on 1500 random mixes of them.
Lesson: a promise about a result ("no word is lost") is tested by measuring that result with an independent function, not by checking the steps.
And a step that can destroy something acts only on what it is sure of, never on all that no exception names.
Promoted to: test (test/scriptsearch.test.js)
Approved by:
