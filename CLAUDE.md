# Scripty

Electron desktop app (plain JavaScript, no framework or bundler) plus an Android companion. Main process: `main.js`; window: `src/app.js`,
`src/sfx.js`, `src/routing-ui.js`, `src/voice-ui.js`, `src/aiapps-ui.js`, `src/chatgpt-ui.js`, `src/phrases-ui.js`, `src/follow-ui.js`, `src/takes-ui.js`, `src/expand-ui.js`, `src/scripts-ui.js`; pure modules shared by both and by tests: `src/core/`; phone page: `src/remote/`. Features are listed in README.md.

## Project contract

- **Verify:** `npm run verify` (= `python scripts/verify.py`): secret scan, JS syntax, unit tests, the app's own smoke check. `--full` adds the
  Android app. Read the output; a skipped step is not a pass. GitHub runs the same command on every pull request (`.github/workflows/verify.yml`).
- **Done** means: acceptance criteria met; a test that failed first; verify green on the current tree; `scripty-reviewer` run on the diff and its
  critical / important findings fixed test-first; README updated when behaviour changed. Say what was not checked.
- **What the user runs is `dist/*.exe`, not the source.** It is rebuilt by itself only when the app's and the mobile version
  differ (`build/autobuild.sh`); otherwise say it is not in the app yet. After a rebuild, compare the packaged `resources/app.asar` with the tree.
- **Audio** is judged at the output: decode the stored file the way the player does and measure that.
- **In a new clone:** run `git config core.hooksPath .githooks` once, so no commit can contain a key.
- **Lessons:** `docs/engineering-lessons/` (Claude drafts as `proposed`; only the owner adopts).
- **Evals:** `python scripts/eval.py validate` must be OK for every task. A real `run` spends usage: ask first. Only the owner saves a baseline.

## Must never

- Send an API key to anything but its vendor's own URL, or to the window, a log or a file in clear.
- Send a generation parameter a model rejects, or drop one silently: `src/core/providers.js` decides, the user is told.
- Download audio from any host but `cdn.freesound.org`, or store anything that is not a WAV `Wav.check` accepts. One exception: from a Scripty the user
  linked (`src/core/routelink.js`), for playing only: private addresses, proved before the key is sent, `Wav.check` first, in memory, never stored. Second exception: a
  line the user had made by their AI voice service (`src/core/voice.js`): `https://api.elevenlabs.io` only, stored only as such a WAV in `voices/`. Third: a sound
  effect made there, in the library only as such a WAV and unused until the user keeps it.
- Download a program or a model except the ones in `src/core/packs.js`: fixed address, size and SHA-256, checked before use, only after the user pressed Install.
- Store or send what the microphone hears, or have it open when the reader (or the try-out) is not following. Only `src/core/ear.js`, on this PC, gets it.
- Let a take that waits for the user's ear, or background music, play for a cue; or start music by itself.
- Change a line the user wrote when making a script longer, except where `src/core/expand.js` allows it, and only after the user pressed Use.
- Search for scripts (`src/core/scriptsearch.js`) anywhere but `en.wikisource.org`: the other sites refuse programs or ask each reader to agree first, so
  they only open in the user's browser. Change a word of a found script: the scan and the AI put in cues, nothing else. Hide what its author says about use.
- Spend money by itself: an AI voice line is made only while AI voices are on and after the user pressed a button that showed the cost, and only once. A sound effect: only after such a button, each quoted one once.
- Let the window name a path or an address: files by dialog token or library id, clips by id from our own search.
- Let a sign-in token of the ChatGPT plan (`src/core/chatgpt.js`) reach anything but `auth.openai.com` and `api.openai.com`, the window, a log, an error or a
  file in clear; fall back from the plan to an API key or the other way round; or learn from text written on a plan.
- Give an AI app (`src/core/aiapps.js`) more than its five tools: read a script, read the brief, add a draft or a new script. It never changes a text, the view
  or the focus, never reaches settings, keys, files or sounds, never costs anything, and is off until the user switches it on. Its secret is kept as a hash
  (Claude desktop's, which is never sent, encrypted); being in clear in that app's own setup is the one stated exception.
- Put text from the AI, the network or a project file into HTML without `esc()`.
- Lose user work: no delete without the user asking; a snapshot before every AI change; originals are kept.
- Contact a paid API, publish, push or delete user data in tests.
