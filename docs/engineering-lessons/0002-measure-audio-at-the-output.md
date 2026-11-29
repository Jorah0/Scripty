# 0002: Measure audio where it is heard
Status: adopted
Date: 2026-11-29
Area: src/core/wav.js, src/app.js

Observed failure: Files stored at the lowest sufficient rate were called lossless, but playback dulled them by up to 6 dB near the top.
Root cause: The checks looked at the stored file; the browser resampler that plays it rolls off near the top of any rate it converts.
Evidence: Tone sweep in Electron: -1.4 dB at 0.42 and -6.0 dB at 0.45 of the stored rate; 0.0 dB after the change.
Correction: Store 48 kHz 24-bit through our own resampler; the self-check decodes the stored file and compares level and distortion.
Lesson: Test a media pipeline at its final output, through the component that really plays it.
Promoted to: test (app self-check, test/wav.test.js)
Approved by: Jorah (2026-11-29)
