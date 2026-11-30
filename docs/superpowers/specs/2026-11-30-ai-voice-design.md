# AI voices: design

Asked for by the owner on 2026-11-30: "Add the ability to allow an api connection to a ai voice generator to allow the ai to talk if desired, but allow
the user to talk primarily till this is enabled" and "eleven labs to impliment ai voice if wanted". The scope is the one proposed to the owner before
that answer: ElevenLabs, and only the characters the user chooses.

## What it does

- Off by default. While off, nothing changes: in the Reader the user reads, the Table read uses Windows voices.
- On: each character has "AI voice" = none (as before) or one of the user's ElevenLabs voices. In the Reader and the Table read, a chosen character's
  lines are spoken by that voice. Everyone else stays as before. The switch can be flipped during a reading (button or hotkey) and takes effect at the
  next line.
- Lines are made before the reading, never during it: **Make lines** shows how many, how many characters, the credits and the size, and starts only after
  the user presses the button. Each line is made once and kept. A line that is not made yet is read as before, and the user is told how many there are.
- AI lines go through the mixer like cue sounds, so the Routing page sends them along.

## Approaches

1. Make lines ahead, keep them as WAV. **Chosen:** no delay in a reading, no repeated cost, works offline, can be routed.
2. Stream while reading. Rejected: pauses, pays again at every rehearsal, a network fault in a performance.
3. Other services. OpenAI's speech models named in its guide end on 2027-01-06; the owner chose ElevenLabs.

## Rules

- The key: encrypted only (refused when Windows encryption is not available), never to the window, sent only to `https://api.elevenlabs.io` as `xi-api-key`,
  redirects refused, removed from any error text.
- Audio comes from `https://api.elevenlabs.io` only (a second exception to the download rule), at most 120 MB, and is stored only as a WAV that
  `Wav.check` accepts, in `<data>/voices/voice-<hash>.wav`. The hash covers text, voice, model and settings. Deleted only when the user presses Delete.
- Nothing is spent unless the switch is on and the user pressed Make (or Try, which says what it costs). A line is never paid for twice: an answer that
  could not be stored yet stays in memory until Scripty closes; the same line asked twice at once is one request. Main makes only lines whose cost it
  was asked for, with the settings of that moment. At most 12,000 characters a line, so that what is paid for can be stored.
- Settings: model, stability, similarity, style, speed, speaker boost, seed, language, text normalization, directions as voice tags. A setting the model
  does not take is not sent, and the page says so. One it refuses anyway is left out and the user is told.
- The window names a line by its text and a voice id (letters and digits only); never a path or an address.
- No paid call in tests: the service is a function the tests supply.

## What the service does (read 2026-11-30)

`POST /v1/text-to-speech/{voice_id}?output_format=`; `GET /v2/voices`, `/v1/models`, `/v1/user/subscription`. Error body
`{"detail": {"type", "code", "message", "param"}}`, or a list of `{loc, msg}` with 422. Formats: `pcm_48000` first (48 kHz, no loss), then
`mp3_44100_192`, then `mp3_44100_128`: some plans refuse the better ones. v3 takes no speed, similarity or speaker boost;
v4 no style or speed; `language_code` is not for multilingual v2. Directions in square brackets work in v3 and v4. Free plans: non-commercial use, no
library voices over the API. The documentation says v4 is available through another API, so the default model is `eleven_multilingual_v2`.

Sources: elevenlabs.io/docs/api-reference/text-to-speech/convert, /voices/search, /models/list, /user/subscription/get, /authentication;
elevenlabs.io/docs/developers/resources/errors; elevenlabs.io/docs/overview/models; elevenlabs.io/docs/overview/capabilities/text-to-speech/best-practices;
elevenlabs.io/pricing; elevenlabs.io/terms-of-use.

## Not in this work

Windows voices for some characters in the Reader, cloning voices, changing speech to speech, a live conversation with an AI.

## Acceptance criteria

1. Off (the default): nothing is made, no reading changes, and main refuses to make a line. (Loading the list of voices is free and only when pressed.)
2. The key never reaches the window, a file in clear, an error, or any other host.
3. Make: the cost is shown first; each line is paid for once; Stop ends after the current line and keeps what was made.
4. Reader and Table read: an AI line plays routed, unvaried, with its words marked over its real length; Pause repeats it from its start; editing,
   stopping and leaving end it; a missing line is read as before.
5. Anything that is not a valid sound, too large, or from elsewhere is never stored. Damaged files count as not made.
6. Each setting reaches the request, or the user is told why not.
