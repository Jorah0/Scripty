# Audio routing: design

Status: approved to build by the owner on 2026-11-29 ("continue with iplimentation"), then corrected after a design check; the corrections are the builder's calls
and are marked (call).

## Intent

In the owner's words: "audio routing for sound bites that play through the reading", "the ability to utilize a stream deck hotkey to play the next
sound", "add routing through each of these", to other Scripty instances on the same network and to OBS. On how: "Do all three but allow the user to
select the routing method."

## Goals

- A cue sound plays on every destination that is on: this PC, OBS (this PC or another), another Scripty.
- The user picks the method for each destination: **Play there**, **Live**, or **Windows device**.
- A Stream Deck key plays the next cue, in step with the reading, from this PC or from a linked one.

## Non-goals and anti-goals

- The read-aloud voice is not routed (it comes from Windows, not from Scripty's mixer). Nor are auditions: the clip finder, the next-source key, the AI
  sound preview, the library and soundboard play buttons (the phone's too), and the cue list's play buttons and "Play all in order" (call). They play on this PC's
  chosen device whether or not This PC is on (call), and stopping one never stops a destination.
- No Stream Deck plugin: its own Hotkey action is enough. No control of OBS (scenes, streaming). No internet relay. No Android change.
- It is a failure if a destination that is slow or gone delays or stops the reading, if a sound plays late, or if a method is swapped without the user.

## Approaches

| | Play there | Live | Windows device |
|---|---|---|---|
| How | sounds are sent ahead, then a small "play" message | one WebRTC audio feed | plays on a chosen output device |
| Reaches | OBS and Scripty, any PC on the network | the same | this PC only |
| Quality | the stored WAV, untouched | Opus, 256 kbps stereo | the stored WAV |
| Trade-off | a sound that has not arrived is missed | compressed; dropouts are heard | OBS must capture that device |

The owner chose to have all three, selectable.

## The page

A new page, "Routing". With everything off, Scripty sounds exactly as today, by the same code path.

    Routing
    This PC             [on ]  volume ====|  device [Default          v]
    OBS on this PC      [on ]  volume ===|   method [Play there       v]  Ready, 12 of 12 sounds      [Copy link] [Remove]
    OBS, gaming PC      [off]  volume ====|  method [Live             v]  Offline                     [Copy link] [Remove]
    Stream mix          [on ]  volume ====|  method [Windows device v] [SteelSeries Sonar - Stream v]             [Remove]
    Scripty on STUDIO   [on ]  volume ====|  method [Play there       v]  Missed 1: thunder           [Remove]
                        [+ OBS link]  [+ Windows device]  [Let another Scripty connect]
    Connect to another Scripty   [Find]  [Paste link]
      Playing sounds from DESK-PC on [Default v] volume ====|   My sound keys control [DESK-PC v]         [Disconnect]
    Stream Deck: add a Hotkey action set to F9 (Next cue). "Work in other apps" is off. [Turn on]

- A method that cannot work for a row is not offered. **Play there** is the default for OBS and Scripty.
- Volume per destination is a trim on top of the existing sound volume. This PC can be off: timing still runs, silently.
- The page warns that OBS gets a sound twice when it also captures the device that This PC plays on. It cannot detect this, so it is text.
- Any number of rows up to 8. Every name and status goes through `esc()`.

## What is routed

The reader, the table read, the cue deck and its keys, timed playback, cue chips in Perform, and a phone's `play-cue`. Stopping sounds (key, Escape, the deck's
or the phone's Stop, pausing or stopping a reading) stops them everywhere. On a linked PC, Stop and Escape also silence what it is receiving (call). If a
receiver loses the sender it fades everything out within 5 s, so nothing keeps playing with no way to stop it (call).

The mixer keeps its own clock: how long a cue takes, and so when the reading moves on, is always decided on this PC and never waits for a destination.

## The next-sound key

Today the deck keeps its own place, so Next during a reading can replay the first cue. Changed, for both the paced reader and the table read:

- When the reader plays a cue, Next moves to the one after it.
- Next during a reading (running or paused) plays the first unplayed cue at or after Next's place. The reader then passes that cue without playing it or
  waiting for it. Cues the reader never reaches (in headings and VISUAL: lines) stay reachable by the key, in text order (call).
- Starting, restarting, or jumping to a line forgets which cues were played and points Next at the first cue from there.
- After the last cue, during a reading, it says so instead of going back to the first. Outside a reading it wraps, as today.
- Replay repeats the last cue heard, from the key or the reader.
- With "Play sound cues" off, the reader neither plays nor moves Next: the key is the only thing playing sounds.
- If the script changes, the paced reader stops as today, and so does the table read, which today carries on with a stale place (call). Opening another
  script resets the deck. Places are never carried into a different script.
- Record timing during a reading also records the cues the reader plays, so the saved timing has no holes. Restart then means "from the reading's place" (call).

Stream Deck: System > Hotkey, set to the same key. F13 to F24 are suggested because nothing else uses them; capture and registration are checked for them.
The button's help says "Work in other apps" must be on, and offers to turn it on. On a linked PC, "My sound keys control" sends Next, Replay and Stop to the
other Scripty instead of the local one. The next-source key stays local. If that PC is offline the user is told; the key does not fall back to the local script.

## Methods

**Play there.** The receiver (an OBS Browser Source page, or a linked Scripty) holds one event connection to the sender, reports what it has, and plays.
- Files: fetched ahead by library id, the current script's cues first from Next onwards. At most 60 MB a sound and 256 MB in all; what does not fit is
  named on the row, with "use Live". Only files `Wav.check` accepts are offered. A changed or removed sound is dropped and fetched again.
- Built-in and AI-made sounds are not sent as audio: the receiver runs the same recipe with the same pitch, level and length. An AI recipe is sent as layers
  only, without its name or keywords, and goes through `sanitizeRecipe` again. The random detail differs between places, as between two plays today.
- "Play" carries a number, what to play, variation, volume, the length limit, and the sender's time. The receiver keeps the clock difference by round trip
  every 30 s (the fastest of the last 8). A message over 500 ms old, or a sound not ready within 500 ms, is skipped and reported as missed. Nothing is queued
  while offline (call: the first version compared against an all-time minimum, which clock drift would have broken).
- The receiver's own limiter applies, so overlapping sounds cannot crackle.

**Live.** One `RTCPeerConnection` per receiver, made in the window; messages pass through main over the same authenticated connection.
- Opus stereo at 256 kbps, no STUN or TURN servers. Main lets only the address of the authenticated connection through (on this PC, its own addresses), so
  the window never names an address. One limit remains: WebRTC answers a connection check from any address that holds this session's password, so a holder of
  a key can make Scripty send small check packets (never audio) to another address; a connection made that way is ended at once (call).
- No connection within 10 s: "Live could not connect" on the row, retried every 30 s. Never a silent change of method.

**Windows device.** The chosen output plays the same mix, beside This PC. This PC's own device works the same way.
- The device is stored by its id and shown by name. If it disappears: an extra device goes offline and plays nowhere else; This PC falls back to the Windows
  default and says so, because a silent reading would be worse.
- A device is switched only after it is known to exist, and a failed switch restores the previous one: in this Electron a failed `setSinkId` suspends the
  context (measured).

**Mixer.** While no Live or extra-device row is on, files play as today. Otherwise cue sounds join one mix: files through a media element into the same
limiter as the built-in sounds, at 48 kHz. Auditions never enter that mix. Measured in Electron 45.5.0: a file element joins the graph at full level,
a second device plays at the same time, Live holds 257 kbps with about 31 ms of buffering on one PC.

## Linking

A server of its own, `src/core/routing.js`, beside Remote Link and sharing its checks (call: an older Scripty would have treated a routing key in the phone
list as a full phone). Its links are kept in `config.remote.routing`, which older versions keep and ignore. Port 47831, changeable if taken.

| Kind | May |
|---|---|
| obs | receive sounds and report status |
| scripty | the same, plus Next, Replay, Stop, if "its keys work here" is on for that row |

- It runs while an OBS or Scripty row is on or pairing is open. With only OBS on this PC it listens on 127.0.0.1 alone. Turning a row off ends its sound, not
  its keys (call). A kind cannot change after pairing.
- **OBS:** Copy link makes a new random key, stores only its hash, and main puts the address on the clipboard; the key is after the `#`, and never goes to the
  window. Making it again replaces the old one. The user adds a Browser Source with that address and turns on "Control audio via OBS". It keeps
  playing in other scenes unless "Shutdown source when not visible" is on. For another PC the link has this PC's address, and the page says it must be copied
  again if that changes.
- **Scripty:** on the sender, "Let another Scripty connect" shows a 10-character code (50 bits, letters and digits that cannot be confused) for 10 minutes, with
  5 tries, separate from the phone code. Find sends a search on the local network; main keeps the addresses and the window gets an id and a name. Where
  searching is blocked, Paste link makes main read an address from the clipboard, accept only a private one (10/8, 172.16/12, 192.168/16, 169.254/16 and
  Tailscale's 100.64/10), and ask with a native dialog.
- The code itself is never sent. Both sides prove it with HMAC over fresh random values, and the key travels encrypted (AES-256-GCM) under a scrypt key made from
  the code, so a machine pretending to be the sender learns neither (call). Linking has a server of its own, open only while a code is shown.
- After linking, everything goes over TLS with that key (ECDHE-PSK, its own port), which proves both sides and never sends the key. The first version asked for a
  proof and then sent the key; a review showed that a relay could obtain it, so it was replaced (call). When the sender's address has changed, the
  receiver searches with the link's id; only a PC with the key can complete the connection there.
- Both sides store the key encrypted, or for the session only without OS encryption.
- Two PCs can each link to the other. A sound received from another Scripty is never routed on, so there is no loop.
- Main makes every connection to another Scripty: private addresses only, no redirects, bounded sizes and times, JSON checked field by field.

## Security: what the owner accepts by approving

1. **A rule exception.** "Download audio from any host but `cdn.freesound.org`" gets: "or from a linked Scripty, for playing only: `Wav.check` first, in
   memory, never written to disk or added to the library". CLAUDE.md and the reviewer's copy say so.
2. **Readable keys.** The OBS key is readable in OBS's settings. Messages to OBS on another PC are plain HTTP, like Remote Link today, so someone on the same
   network who can watch traffic could copy an OBS key and hear the sounds. Links between two Scriptys are encrypted. No key of either kind can read
   scripts, settings or API keys, or use AI. Cue labels are not sent, only library ids, built-in names and recipe layers.
   Live audio is encrypted; to OBS on another PC, someone able to alter network traffic could still intercept it.

## Testing

Each item has a test that failed first; each security rule is broken once on purpose from a green baseline.

- Unit: both kinds against every address and command, Remote Link unchanged, bind address for each combination, key hashes, search replies only while
  pairing is open, private-address check, no redirects, size and time limits, late and repeated messages, clock drift and steps, the pairing handshake against a wrong code and an impostor, WAV and recipe checks on the receiver.
- Self-check, in the real window, silent by muting the window's output (volume 0 would leave nothing to measure): the next-sound rules above for both readers; auditions never routed; everything off uses today's path;
  a second window acting as OBS on the real page receives, plays, misses and reports; two Scripty servers in one process link both ways; Live level measured
  at the receiver with a known-good control; a missing device; a destination that stalls does not delay the reading.
- Audio: tone level and distortion through the mixer are compared with the file played directly, at the output (lesson 0002).
- By hand, by the owner: the physical Stream Deck, OBS, a second PC, a real second output device, the Windows firewall. Reported as not checked until then.

## Build order

1. The next-sound rules and the Stream Deck help. 2. This PC's device, extra devices and the mixer. 3. Roles, Play there, OBS. 4. Linking another Scripty.
5. Live. Each is useful alone, and is verified and reviewed before the next. Then the exe is rebuilt and compared.

## Left to the builder

File layout, wording, message format, search port, how a sound is kept ready to start, icon.

## Sources

Read on 2026-11-29.
- OBS Browser Source (autoplay allowed, "Control audio via OBS" and the two defaults above): https://github.com/obsproject/obs-browser
  (`browser-app.cpp`, `obs-browser-source.cpp`, `obs-browser-plugin.cpp`, `data/locale/en-US.ini`)
- Secure contexts (`setSinkId` is not available on a plain-HTTP network page): https://developer.mozilla.org/en-US/docs/Web/API/AudioContext/setSinkId
- Opus parameters: https://www.rfc-editor.org/rfc/rfc7587
- Key names F1 to F24: https://www.electronjs.org/docs/latest/tutorial/keyboard-shortcuts
- Stream Deck F13 to F24: https://www.elgato.com/explorer/products/stream-deck/how-to-use-elgato-stream-deck-with-any-application/
  (seen as a search summary only)
