# Scripty — AI Script Studio

A Windows desktop app for writing, revising and performing scripts with AI. Use one AI for quick work, or several together in a **Writers' Room**.

![logo](build/icon.png)

## What it does

| Area | Features |
|---|---|
| **AI engines** | Claude, ChatGPT, Gemini, Ollama (local), LM Studio (local), OpenRouter, Groq, Mistral, DeepSeek, Grok, Together AI, and any custom OpenAI-compatible server. Streaming output, a stop button, and a model list fetched from each provider. |
| **Single or multi-AI** | **Single AI**, or a **Writers' Room** with three strategies: *Draft & Merge* (every AI drafts in parallel, then a lead AI merges the best parts), *Relay* (Outline → Draft → Critique → Polish, with a different AI per stage), *Compete & Judge* (every AI drafts, a judge scores them and picks a winner). All drafts stay viewable side by side. |
| **Tasks** | Create from scratch · Revise an existing script · Fix & Polish (keeps the author's voice) · Continue · Adapt source material into a new format. |
| **22 script types** | YouTube, Shorts/TikTok/Reels, ASMR, podcast, audio drama, screenplay, TV episode, stage play, commercial, sales letter/VSL, explainer, tutorial, documentary, voiceover, audiobook, meditation/sleep story, speech, livestream run-of-show, interview, comedy sketch, game dialogue, and written pieces. Each type has its own conventions, speaking rate, typical length and element options (e.g. ASMR triggers, YouTube hooks/CTAs). |
| **Brief** | Title, ideas (with AI brainstorm, which never shows an idea twice and asks for new ones each press), focus, audience, tone chips, tags, point of view, rating, language (25), lines (said aloud, emotes only, or a mix; an emote is written `NAME: (action)` so the reader skips it; an emotes-only script is measured by all its words, as read, since none are spoken), each new draft (and each writer in the Writers' Room) taking a different random angle so the same brief does not come back alike, while revising, fixing, continuing, merging and judging keep to the text, Titles and Thumbnail ideas told what they suggested before, number of people and character notes, extra instructions, and toggles for SFX, music, pauses, visual notes and timestamps. **Prompt preview** shows the prompt and lets you edit it (without the random angle, which Generate adds). |
| **Scene & lore (ASMR)** | Set a location (pick one or type your own), or just describe what you want, plus context and backstory, and lore for each character. Any part is enough: the AI treats it as canon in every draft, revision and Assist action, and invents the rest to fit. |
| **Length** | Set a target in minutes, seconds, words or pages. Scripty converts it at that type's speaking rate (or your own WPM), shows typical ranges and sweet spots, and tracks runtime live (pauses included). One-click **Trim/Expand to target**. Also shows speaker share, readability and sentence length. |
| **Assist** | Applies to a selection or the whole script: Rewrite, Shorten, Expand, Punch up, Simplify, Fix grammar, Funnier, More emotional, Add SFX cues, Stronger hook, Add CTA, Better dialogue, custom instructions, retone, translate, convert to another script type. Extras: script doctor, titles, description & tags, thumbnail ideas, chapters, logline, and "ask about this script". |
| **Phrases** | A tab for short lines, either said aloud or as emotes (one toggle; an emote is an action, shown and copied as `*leans in close*` and put in a script as `(leans in close)` so it is not read aloud): praise, affection, comfort, flirt, tease, command, degrade, roast, taunt and more, or a kind you type yourself. Pick several kinds and Generate makes one set of each, one after another (Stop ends the rest). Every generation takes a random angle and is told what was made before, and a line made before is never kept again. Pick how strong (Gentle to Extreme, or Rising through all five), the form each line takes (question, order, "I…", "You…", pet name, whisper, exclamation, promise, or up to 50 forms you add yourself, which are kept; pick up to eight and the list mixes them), how long and how many, and optionally who says it and to whom. Lines appear as they are written; click one to copy it or add it to your script at the cursor. Every generation is kept and searchable, **More** makes another set like it, and nothing is deleted unless you delete it. Uses the AI chosen in the Studio, only when you press Generate. |
| **Sound effects** | Any `[SFX: …]` or `[MUSIC: …]` cue becomes a clickable chip in **Perform** mode. 40 built-in sounds are synthesized live (rain, thunder, knocks, footsteps, tapping, crinkling, page turns, whoosh, applause, …). Add your own audio files with keywords, and override the match for any cue. Every stored sound is a 24-bit, 48 kHz WAV, converted with a resampler that is flat to the top of the range; mono only when both sides match (binaural stays stereo), silence trimmed. Built-in sounds are stereo and run through a soft limiter. |
| **Real sound clips** | **Find** on any cue (or the Sounds page) searches free Freesound recordings through Openverse, downloads the best candidates and measures them for distortion, level and silence. Clips are ranked by match first, then by recording quality (bandwidth and background noise). Test each one, or press **F7** to hear the next, then use it: loudness is matched by ear and leading silence skipped. Anywhere else, **F7** plays the next audio source for the current cue. One click fills every unmatched cue. Only CC0, public-domain and CC BY clips; **Copy credits** gives the attribution text. Only the cue's words are sent. |
| **Perform** | **Reader**: you read aloud while Scripty follows at your words per minute, marks each word, holds the pauses and plays every sound when you reach it. Pause, change pace or jump to any line as you go; full screen with large text. The **Next** key (F9, or a Stream Deck Hotkey button set to it) plays the next cue in step with either reading: a cue you fire early is not played again. **Table read** with text-to-speech, a voice and pitch per character, and sound cues played in order. Full-screen **teleprompter** (speed, size, mirror mode). |
| **Safety net** | Autosave, plus a snapshot before every AI change. One-click undo and a full version history. |
| **ChatGPT plan (optional)** | On the **AI** page, **Continue with ChatGPT** signs you in through your browser, and Scripty's writers can then use your ChatGPT plan. It is a separate choice from the ChatGPT **API**: neither ever falls back to the other, and where the plan is in use Scripty says so. Plan limits show **Manage usage** instead of costing anything. Temperature and output length are not accepted on this route; text written on the plan is kept out of the Model Lab. OpenAI offers this as a preview for open-source, locally run apps. |
| **AI apps (optional)** | Use your Claude or ChatGPT **plan** from its own app instead of an API key. Switch it on under **AI apps**, then connect Claude desktop (save the extension and double-click it), ChatGPT / Codex or Claude Code (copy the setup and paste it). The app can list and read your scripts, read the brief with your lore and sound cue rules, create a new script, and send drafts into **AI Runs**, where you decide what to use. It cannot change a script, and never sees keys, settings, files or sounds. Only this PC can reach it, and each app can be disconnected on its own. |
| **Follow where I'm reading** | A switch in the Perform bar (and a key, under Settings). On: Scripty listens to your microphone and goes where you are in the script, so each sound plays when you reach it, on this PC and in your OBS links. It waits when you stop, and finds you again when you skip or go back. Off: the reader moves at your words per minute. You can switch it while you read. Recognition runs on this PC in English (a one-time download of about 660 MB); what you say is never stored or sent. Microphone, how early sounds play, and a try-out are behind the microphone button |
| **Takes** | Press **Takes** on a cue, or **Takes for every cue**, for several different sounds per cue. They play in turn, never the same one twice in a row. They come from this PC (free: Stable Audio 3 Small, a one-time download of about 1.7 GB, best with a graphics card), from ElevenLabs (the credits are shown before anything is made), or from free recordings. Each one is measured for distortion, level and muffled sound, and then waits until you have heard it and pressed **Keep** |
| **Background music** | **Music: on / off** in the Perform bar, or a key. One track per script, from your own file or made on this PC (a second download of about 1.1 GB if you have the sound maker), repeats under everything, also in OBS. It never starts by itself. A link set to **Play there** takes tracks up to 60 MB (about 3½ minutes of stereo); **Live** has no limit |
| **Make it longer** | On the Length page: choose any length, also beyond the brief's. Scripty adds new passages part by part, through the whole script, before the ending, or after the line with the cursor. Your lines stay as they are; only the ending and the lines next to something new may be adjusted. You see every change, leave out what you do not want, go on adding, or put it in the script, with Undo |
| **AI voices (optional)** | You read; the AI talks only if you switch it on. Add an ElevenLabs key on the AI page, give any character an AI voice under **Perform > Voices**, and press **Make AI lines**: Scripty shows the number of lines and the credits first, makes each line once and keeps it on this PC. Then the Reader and the Table read speak those characters and everyone else is read as before. Switch it on or off at any time, even during a reading, with the button or a hotkey. Every voice setting is there (model, stability, similarity, style, speed, seed, ...), with a note about those a model does not use; directions such as (whispering) go along to models that act on them. AI lines follow **Routing** like any other sound. ElevenLabs' free plan is for non-commercial use. |
| **Routing** | Send the cue sounds of a reading to other places, each with its own switch and volume: a second **Windows device**, **OBS** (a Browser Source link, no plugin, on this PC or another) or **another Scripty** on your network, linked by typing a 10-character code. For OBS and another Scripty you choose the method: **Play there** sends sounds ahead in full quality and plays them on time, or skips and names them; **Live** streams the mix (stereo, 256 kbps), for sounds of any length. A linked PC's Next, Replay and Stop keys can drive this one. Trying a sound always stays on this PC. Scripts, settings and API keys never travel. A link between two Scriptys is encrypted; a link to OBS on another PC is not, so use that on a network you trust. |
| **Remote Link** | A portable companion app for a phone, tablet or second PC. Link it by scanning a QR code or typing a 6-digit code, then control Scripty from it: generate or stop, table read, the desktop teleprompter (play, speed, scroll), every sound cue and the sound board (played on the desktop *or* on the device itself), Assist and extras, projects, plus a teleprompter that runs on the device. Install it with "Add to Home Screen". |
| **Import / export** | Import TXT, MD, Fountain, SRT/VTT, HTML, RTF and Scripty projects, in UTF-8, UTF-16 or Windows encoding. Export PDF, HTML, TXT, Markdown, Fountain, timed SRT subtitles, and project JSON. |

## Cue syntax

```
ALEX: Lines look like this.            ← speaker lines (or screenplay-style NAME on its own line)
(whispering)                            ← performance direction
[SFX: rain on the window]               ← clickable sound effect
[MUSIC: soft piano fades in]            ← music cue
[PAUSE 3s]                              ← timed pause (counted in runtime)
VISUAL: B-roll of the city at night     ← visual note (not counted as spoken)
## [01:30] Section title                ← section heading
```

## Install and run

- **Use the app:** run `dist\Scripty Setup 1.1.1.exe` (installer with Start-menu and desktop shortcuts) or `dist\Scripty-Portable-1.1.1.exe` (no install).
- **Connect an AI:** open the **AI** page (left rail), paste an API key, then press **Models** and **Test**. Keys are encrypted with Windows DPAPI. Keys in environment variables such as `ANTHROPIC_API_KEY`, `OPENAI_API_KEY` or `GEMINI_API_KEY` are picked up automatically.
- **Free and local:** install [Ollama](https://ollama.com), run `ollama pull llama3.2`, and choose Ollama.

## Remote Link (control Scripty from your phone)

1. In Scripty, open **Remote** in the left bar and switch on **Remote Link**. The first time, allow Scripty through Windows Firewall on *Private* networks.
2. On your phone, scan the QR code, or open the address shown and type the 6-digit code. Codes are single-use and expire after 10 minutes.
3. Optional: use your browser's **Add to Home Screen** so the remote opens like an app.

**From anywhere:** install [Tailscale](https://tailscale.com) (free) on the PC and the phone, then use the PC's Tailscale address. Don't port-forward the link to the public internet; it uses plain HTTP and is designed for trusted networks.

**Security:** the link is off by default. Device tokens are random 256-bit values, and only their hashes are stored. Pairing locks after repeated wrong codes. Commands are allow-listed. You can unlink any device on the Remote page.

## Android app (Scripty Remote)

- **Install:** on the PC open **Remote**, switch it on, and scan the **Android app** QR code with the phone. You can also copy `dist\Scripty-Remote-1.1.1.apk` to the phone. Allow "install unknown apps" when Android asks.
- **Link:** open Scripty Remote and type the PC address, or scan the pairing QR with the camera and choose *Open with Scripty Remote*.
- **Update over the link:** only when the phone's version differs from the one bundled with Scripty, the device shows **Update app** on the Remote page. That pushes the update to that phone only. The phone downloads it from the PC, checks its SHA-256, package name and signature, installs it and reopens itself. The first update asks for one confirmation tap. On Android 12+ later updates need no tap. If Android blocks the automatic reopen, a "tap to open" notification appears.
- **Windows app:** it changes only when you launch the Setup `.exe`. While working on the source, the automatic rebuild runs only when the version in `package.json` differs from the mobile app's; `npm run dist` builds by hand.
- **Try it without a phone:** `npm run emulator` boots an Android 14 phone emulator (installed once, about 1.5 GB), installs the APK and opens it. In the emulator this PC is `10.0.2.2`, so link it with `10.0.2.2:47830` and the 6-digit code.
- **Test it:** `npm run test:android` runs the real APK in a headless emulator against a real Remote Link server: QR deep link, app version, live state, tapping a control, the app bridge, Back to the connect screen, relaunch, unlink, re-linking by code, and being recreated by Android (still linked, and still with the PC you changed to). Add `-- --show` to watch.
- **Build:** `npm run android` (output `android\dist\`), then `npm run dist` to bundle it. The signing key lives in `android\keystore\`, which is git-ignored. **Back it up.** Every future update must be signed with the same key.

## Develop

```
npm install
npm start          # run the app
npm run verify     # unit tests + launch self-check (must pass)
npm run icon       # re-render every icon from one drawing (Python + Pillow)
npm run cert       # make this PC's code-signing certificate (once)
npm run dist       # build the installer and portable exe into dist/
```

### Signing the Windows app

- **This PC's own certificate:** `npm run cert` makes it once (self-signed, 5 years) and writes its public part to `dist\Scripty-certificate.cer`. The private key stays in your Windows account and cannot be exported. Every `npm run dist` then signs the app, the uninstaller, the Setup and the Portable `.exe`. Without a certificate the build still works and says **NOT SIGNED**.
- **What that proves:** that a file is unchanged since it was signed here, but only if the signature's thumbprint is the one `npm run cert` printed. The name proves nothing: anyone can make a certificate called Scripty. Windows does not know the publisher, so other PCs still warn. Nothing is added to a trusted list. Adding the `.cer` to your own *Trusted Root Certification Authorities* makes your PC trust everything signed with this key, and any program running as you can sign with it, so do it only on a PC that is yours, if at all, and never ask other people to.
- **A public certificate** names you as the publisher. A certificate authority has to check your identity, and it costs money.
  - *Certificate in the Windows store* (a USB token or a vendor's cloud key): set `SCRIPTY_SIGN_SHA1` to its thumbprint and run `npm run dist`. Files are timestamped, and the build stops if that certificate is missing or the result is not valid. A `.pfx` goes into the store first: `CSC_LINK` and electron-builder's own certificate options are refused, so a build is never signed with another certificate than the one you named.
  - *Microsoft Artifact Signing* (Azure): open to individual developers in the United States and Canada, and to organizations in more countries. It needs a paid Azure subscription. Register `Microsoft.CodeSigning`, create a signing account, get the role *Artifact Signing Identity Verifier*, complete the identity check in the portal (1 to 30 business days), create a *Public Trust* certificate profile, and give the app that signs the role *Artifact Signing Certificate Profile Signer*. Then in `package.json` replace `signtoolOptions` with `"azureSignOptions": { "publisherName", "endpoint", "codeSigningAccountName", "certificateProfileName" }`, and set `AZURE_TENANT_ID`, `AZURE_CLIENT_ID` and `AZURE_CLIENT_SECRET` in the environment, never in a file here.
  - Either way SmartScreen can still warn at first. Its reputation builds up with downloads.
- **Android** has its own key (above). It stays as it is: a phone updates only to an app signed with the same key.

`node --test` covers the core logic (length math, prompts, cue parsing, sound matching, provider requests and stream parsing). `electron . --smoke` launches the real app, runs an in-app self-test across every view, and fails on any console error. Add `--shot=<dir>` to save screenshots.

Data (projects, settings, sound library) lives in `%APPDATA%\Scripty`.
