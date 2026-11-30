# Audio routing Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Cue sounds play on this PC, in OBS and on another Scripty, by a method the user picks, and one key plays the next cue in step with the reading.

**Architecture:** `src/sfx.js` gains an output mixer and a `routed` flag per play. `src/core/routing.js` (main process) is a second HTTP server with its own
links, used by the OBS page and by `src/core/routelink.js`, the client for another Scripty. `src/route/` is the OBS page; `src/routing-ui.js` is the Routing page.

**Tech Stack:** Electron 45.5, plain JavaScript, Node `http` / `dgram` / `crypto`, Web Audio, WebRTC. No new dependency.

**Spec:** `docs/superpowers/specs/2026-11-29-audio-routing-design.md`

## Global Constraints

- With everything off, sounds take today's code path unchanged.
- The reading's clock is local: nothing awaits a destination.
- Keys: only hashes on the sender; encrypted on the receiver; never to the window, a log or an error text.
- The window never names an address, a path or a key. Outside text reaches HTML only through `esc()`.
- Received audio: `Wav.check`, memory only, 60 MB a sound, 256 MB in all. Received recipes: `sanitizeRecipe`.
- Late limit 500 ms; lost-sender fade within 5 s; Live timeout 10 s, retry 30 s; code 10 characters, 10 minutes, 5 tries; port 47831; 8 rows.
- Every task: failing test seen first, `gfy edits` read, `npm run verify` read, `scripty-reviewer` run, fixes test-first, commit. Not pushed.
- Tests contact nothing outside this PC, use a temporary profile, and make no audible sound.

## Review Focus

1. A library file edited or removed while a receiver holds it: the new one is used or the row says missing, never the old sound (Task 3).
2. The sender sleeps and wakes, or its clock jumps: the next cue plays, nothing old plays (Task 3).
3. Two keys pressed at once, or the reader reaching a cue as Next fires it: it plays once (Task 1).
4. The stored device or link is from another PC's settings file: the row says unavailable, the app starts normally (Tasks 2, 4).
5. A script with no cues, an unmatched cue, or only visual-line cues: Next says what it did and the reading goes on (Task 1).

---

### Task 1: Next in step with the reading, and the Stream Deck help

**Files:** Modify `src/app.js` (perform view, readers, deck, settings page, `openProjectObj`); README.

**Interfaces:** Produces: cue items of `state.readSeq` carry `cue` (index into `deckCues()`); `deck.done: Set<number>`; `deckFrom(seqIndex): void`;
`deckPass(it): boolean` (true: the key already played it); `readingOn(): boolean`.

- [ ] **Step 1:** failing checks in `readerCheck` (sound engine stubbed): reader plays cue 0, then `deckNext()` plays cue 1 and the reader does not repeat it;
  Next twice ahead skips both; jump back replays from there; end of cues says so and does not wrap; sounds off: Next plays cue 0 then 1 while the reader
  passes both; heading and VISUAL cues reachable; Replay after the reader played; table read the same; an edit stops the table read; project switch resets;
  timing recorded while reading includes the reader's cues; Restart mid-reading; unmatched cue; no cues at all.
- [ ] **Step 2:** `npm run smoke`: those checks fail, nothing else.
- [ ] **Step 3:** implement. `buildPerform` assigns `cue` by text position: the nth chip of a line is the nth non-pause cue of that line.
- [ ] **Step 4:** settings card shows the Stream Deck steps with the current Next key and, when "Work in other apps" is off, a button that turns it on. Check F13
  is captured and registered.
- [ ] **Step 5:** verify, review, commit.

### Task 2: Output devices and the mixer

**Files:** Modify `src/sfx.js`, `src/app.js`, `src/index.html`; Create `src/routing-ui.js`; Test: self-check.

**Interfaces:** Produces: `Sound.play(target, maxSeconds, routed)`; `Sound.stopAll(routed)`; `Sound.setLocal({ on, volume, deviceId }): Promise<string>` ('' or why not);
`Sound.setDevices([{ id, deviceId, volume }]): Promise<{ [id]: string }>`; `Sound.feed(): MediaStream`; `Sound.onRouted(fn)` called with
`{ type: 'play', n, id, recipe?, file?, v, volume, max } | { type: 'stop', n }`.

- [ ] **Step 1:** failing self-checks: auditions do not reach `onRouted` or the feed; off uses no mixer; This PC off keeps cue timing and lets auditions sound; a
  missing device is reported and the rest plays; a refused switch leaves the context running; a file's tone through the mixer matches its direct level
  within 0.5 dB and distortion within 3 dB, with a control; 20 overlapping sounds stay within full scale; stop fades.
- [ ] **Step 2:** run, see them fail. **Step 3:** implement. **Step 4:** Routing page with This PC and Windows device rows. **Step 5:** verify, review, commit.

### Task 3: The routing server, Play there, OBS

**Files:** Create `src/core/routing.js`, `src/route/index.html`, `src/route/route.js`, `test/routing.test.js`; Modify `main.js`, `preload.js`, `src/core/remote.js`
(export the shared checks), `src/routing-ui.js`, `package.json` `files` if needed.

**Interfaces:** Produces `createRouting({ staticDir, load, save, readSound, onCommand, onStatus, now }) -> { start, stop, setRows, offer(list), send(msg),
linkObs(id): string, pairOpen(), pairClose(), remove(id), status() }`; `RouteClock` and `Player` in `route.js`, reused by Task 4.

- [ ] **Step 1:** failing unit tests for every line of the spec's "Unit" test list that concerns the server, over real HTTP. **Step 2:** see them fail.
- [ ] **Step 3:** implement server, page, player. **Step 4:** self-check: a hidden, muted second window opens the real OBS page and plays, stops, misses and reports.
- [ ] **Step 5:** break each security rule once from a green baseline. Verify, review, commit.

### Task 4: Linking another Scripty

**Files:** Create `src/core/routelink.js`, `test/routelink.test.js`; Modify `src/core/routing.js`, `main.js`, `preload.js`, `src/routing-ui.js`, `src/app.js`, `CLAUDE.md`,
`.claude/agents/scripty-reviewer.md` (the rule exception), README.

**Interfaces:** Produces `createRouteLink({ load, save, encrypt, decrypt, onEvent, now }) -> { find(), pair(foundId, code), paste(text), connect(), disconnect(id),
command(id, 'next-sound' | 'replay-sound' | 'stop-sounds'), status() }`; `handshake` functions in `routing.js` shared by both ends.

- [ ] **Step 1:** failing tests: pairing both ways in one process, wrong code, impostor, replayed proof, 5 tries, expiry, address change, private addresses,
  redirect, oversize, non-WAV, bad recipe, loop prevention, keys switch, Stop while the sender is offline. **Step 2:** see them fail.
- [ ] **Step 3:** implement. **Step 4:** self-check with two servers. **Step 5:** break each rule once; `python scripts/eval.py validate`; verify, review, commit.

### Task 5: Live

**Files:** Modify `src/core/routing.js`, `src/core/routelink.js`, `src/route/route.js`, `src/routing-ui.js`, `src/app.js`; Test: `test/routing.test.js`, self-check.

**Interfaces:** Produces `rewriteSdp(text, address): string` in `routing.js` (every candidate and connection line carries `address`, anything unparsable is
dropped, at most 32 KB); messages `offer`, `answer`, `candidate`.

- [ ] **Step 1:** failing tests for `rewriteSdp` (host names, public addresses, IPv6, junk, oversize) and for the 10 s and 30 s rules; a self-check that measures the
  level at the receiver, with a control. **Step 2:** see them fail. **Step 3:** implement. **Step 4:** verify, review, commit.

### Task 6: Finish

- [ ] README; `npm run verify` on the clean tree; whole-branch review; `npm run dist` with the app closed; compare `resources/app.asar` with the tree; packaged smoke.
