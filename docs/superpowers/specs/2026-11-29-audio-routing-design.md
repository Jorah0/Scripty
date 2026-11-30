# Audio routing: design

Status: waiting for the owner's approval.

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
  sound preview, the library and soundboard play buttons. They play on this PC only, so trying a sound never goes out on a stream.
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

Everything that plays through `playCueLabel`: the reader, the table read, the cue deck and its keys, timed playback, cue chips in Perform, and a phone's
`play-cue`. Stopping sounds (key, Escape, pausing or stopping a reading) stops them everywhere.

The mixer keeps its own clock: how long a cue takes, and so when the reading moves on, is always decided on this PC and never waits for a destination.

## The next-sound key

Today the deck keeps its own place, so Next during a reading can replay the first cue. Changed, for both the paced reader and the table read:

- When the reader plays a cue, Next moves to the one after it.
- Next during a reading (running or paused) plays the first cue at or after the reading's place that has not played. The reader then passes that cue without
  playing it or waiting for it.
- Starting, restarting, or jumping to a line forgets which cues were played and points Next at the first cue from there.
- After the last cue, during a reading, it says so instead of going back to the first. Outside a reading it wraps, as today.
- Replay repeats the last cue heard, from the key or the reader.
- With "Play sound cues" off, the reader neither plays nor moves Next: the key is the only thing playing sounds.
- If the script changes, the reader stops as today; places are never carried into a different script.

Stream Deck: System > Hotkey, set to the same key. F13 to F24 are suggested because nothing else uses them; capture and registration are checked for them.
The button's help says "Work in other apps" must be on, and offers to turn it on. On a linked PC, "My sound keys control" sends Next, Replay and Stop to the
other Scripty instead of the local one. The next-source key stays local. If that PC is offline the user is told; the key does not fall back to the local script.

## Methods

**Play there.** The receiver (an OBS Browser Source page, or a linked Scripty) holds one event connection to the sender, reports what it has, and plays.
- Files: fetched ahead by library id, the current script's cues first from Next onwards. At most 60 MB a sound and 256 MB in all; what does not fit is
  named on the row, with "use Live". Only files `Wav.check` accepts are offered. A changed or removed sound is dropped and fetched again.
- Built-in and AI-made sounds are not sent as audio: the receiver runs the same recipe (AI recipes through `sanitizeRecipe` again) with the same pitch,
  level and length. Their random detail differs between places, as it does between two plays today.
- "Play" carries a number, what to play, variation, volume, the length limit, and the sender's time. The receiver remembers the smallest delay it has seen;
  a message more than 500 ms slower than that, or a sound not ready within 500 ms, is skipped and reported as missed. Nothing is queued while offline.
- The receiver's own limiter applies, so overlapping sounds cannot crackle.

**Live.** One `RTCPeerConnection` per receiver, made in the window; messages pass through main over the same authenticated connection.
- Opus stereo at 256 kbps both ways of negotiation, no STUN or TURN servers, so nothing leaves the network. Addresses are sent only to linked receivers;
  Scripty's side offers real local addresses, because hidden ones often do not resolve between PCs.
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

Uses the existing Remote Link server (same port, host check, limits) with a role per device. A device with no role is a phone, as today.

| Role | May |
|---|---|
| phone | what it may do today |
| obs | receive sounds and report status |
| scripty | the same, plus Next, Replay, Stop |

- The server runs while Remote Link is on or an OBS or Scripty row is on. Only OBS on this PC: it listens on 127.0.0.1 alone. With Remote Link off, pairing a
  phone is refused and phones get 403. A role never opens another role's addresses, and a role cannot be changed after pairing.
- **OBS:** Copy link makes a new random key, stores only its hash, and main puts the address on the clipboard; the key is after the `#`, and never goes to the
  window. Making it again replaces the old one. The user adds a Browser Source with that address and turns on "Control audio via OBS". It keeps
  playing in other scenes unless "Shutdown source when not visible" is on. For another PC the link has this PC's address, and the page says it must be copied
  again if that changes.
- **Scripty:** on the sender, "Let another Scripty connect" shows the 6-digit code for 10 minutes (same lockout as phones) and answers searches during that
  time only. On the receiver, Find sends a search on the local network; main keeps the addresses and the window gets only an id and a name. Where searching is
  blocked, the sender copies a link (address, no key) and the receiver's Paste link makes main read the clipboard itself, accept only a private IPv4 address
  and ask with a native dialog. The code is needed either way. The receiver's key is stored encrypted, or for the session only without OS encryption.
- Two PCs can each link to the other. A sound received from another Scripty is never routed on, so there is no loop.
- Main makes every connection to another Scripty: private addresses only, no redirects, bounded sizes and times, JSON checked field by field.

## Security: what the owner accepts by approving

1. **A rule exception.** "Download audio from any host but `cdn.freesound.org`" gets: "or from a linked Scripty, for playing only: `Wav.check` first, in
   memory, never written to disk or added to the library". CLAUDE.md and the reviewer's copy say so.
2. **Readable keys.** The OBS key is readable in OBS's settings. Scripty-to-Scripty and OBS messages are plain HTTP on the network, like Remote Link today,
   so someone on the same network who can watch traffic could copy a key: an obs key to hear the sounds, a scripty key also to press Next, Replay and Stop.
   Neither can read scripts, settings or API keys, or use AI. Live audio is encrypted, but someone able to alter network traffic could still intercept it.
   Cue labels are not sent, only library ids, built-in names and recipes.

## Testing

Each item has a test that failed first; each security rule is broken once on purpose from a green baseline.

- Unit: roles against every address and command, old devices without a role, bind address for each combination, key hashes, search replies only while
  pairing is open, private-address check, no redirects, size and time limits, late and repeated messages, WAV and recipe checks on the receiver.
- Self-check, in the real window with sound volume 0: the next-sound rules above for both readers; auditions never routed; everything off uses today's path;
  a second window acting as OBS on the real page receives, plays, misses and reports; two Scripty servers in one process link both ways; Live level measured
  at the receiver with a known-good control; a missing device; a destination that stalls does not delay the reading.
- Audio: tone level and distortion through the mixer are compared with the file played directly, at the output (lesson 0002).
- By hand, by the owner: the physical Stream Deck, OBS, a second PC, the Windows firewall. Reported as not checked until then.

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
