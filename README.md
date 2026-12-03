# delta_rot

A real-time **spectral datamosh** and **ADPCM databending** audio effect. It is a playable browser prototype, written so the engine can be ported to a VST3/CLAP plugin.

Video datamoshing works by applying a codec's *motion* (P-frames) to the *wrong picture* (a missing or stale I-frame). delta_rot does the same thing to sound. Every STFT frame is stored as a **delta** from the previous one. Between keyframes, those deltas are applied to a picture of source **A** that has gone stale, with the motion usually coming from source **B**. The result then goes through a real 4-bit IMA-ADPCM codec whose bitstream gets corrupted.

## Run it

```bash
npm start
```

Then open http://localhost:8765 and press **Start audio**. Use headphones: the `Raw v1 (harsh)` preset is harsh on purpose. You can also serve `prototype/` with any static server; the page is a single self-contained HTML file.

| Input | What it does |
|---|---|
| **A · picture** | What the sound is made of. |
| **B · motion** | How it changes. You only hear B's motion, never B itself. |
| **MOSH** (hold `M`) | The datamosh cut. The picture becomes A from one beat ago, all motion comes from B, and keyframes are skipped. Release to heal. |
| **BLOOM** (hold `B`) | Repeats recent motion: a swelling spectral freeze. |
| **HEAL** (`H`) | Forces a keyframe now. |

The built-in loops are 8 s at 120 BPM in A minor and play in sync. You can also load an audio file or use the microphone.

## How it works

- **Encoder:** a 2048-point STFT with a 512-sample hop. Per bin, each frame stores a log-magnitude delta plus a phase advance. The phase advance is the phase vocoder's instantaneous frequency, which plays the role of a motion vector.
- **Decoder:** I-frames set the reference to A's real spectrum. P-frames add the deltas, blended between A's and B's motion. With motion from A and no glitches, the deltas add back up to exactly A (verified to within 152 dB).
- **ADPCM stage:** a real IMA-ADPCM encoder and decoder. Corruption flips bits or jolts the step index, so the decoder drifts away from the encoder until the next block-header resync.

### What keeps it musical

The first version was harsh. Each cause was found, measured and fixed:

| Cause | Fix |
|---|---|
| B's motion is the ratio `B[now] / B[keyframe]`, which explodes where B was quiet. | B's motion is ignored below −48 dB of its recent peak. Its *total* excursion since the keyframe is capped at about ±22 dB, so steps still add up correctly and the level doesn't drift. |
| Overall level drifts. | **Level lock**: per frame in the spectrum, plus a slow makeup gain after the frames are recombined. |
| Per-bin motion carries B's noise into A. | **Motion detail**: smooths B's motion across frequency, so B moves A like a formant filter. |
| B's phase drags A's partials to inharmonic frequencies. | **Pitch from** separates pitch from motion (default: A). **Snap to scale** quantizes to a key. |
| Keyframes and codec resyncs snap instantly. | **Heal glide**, and faded resync offsets. |
| Blooms compound forever and grow the noise floor. | Blooms repeat smoothed motion, weaken on each repeat, and only swell bins within 40 dB of the loudest. |
| Clamping the reference at silence keeps rises but drops falls, so quiet bins creep up. | The internal state can go below silence; clamping happens only at synthesis. |
| Glitches land at random times. | **Groove**: heals, blooms, vector errors and codec damage happen on a tempo grid. |
| Codec damage is spiky and fizzy. | "Step jolt" damage, and only the codec's *error* is low-passed. |

## Tests

```bash
npm test
```

There are no dependencies; it needs Node 18 or newer. `tests/harness.js` loads the DSP engine and the loops straight out of `prototype/index.html`, so the checks always run against the code the page runs.

- `tests/presets.test.js` checks every preset against its dry input (level, energy above 5 kHz, spectral flatness). It also checks that the Transparent preset reconstructs the input, and runs a stress test with every setting maxed for NaNs and peaks.
- `tests/mosh.test.js` checks that a 1 s MOSH hold is audible in every preset, without changing the level by more than 4 dB or adding high-frequency energy.

Results at the time of the first commit:

| Preset | Level vs dry | Energy > 5 kHz |
|---|---|---|
| Raw v1 (harsh) | +14.8 dB | 81.1 % |
| Drums pump the pad | −1.1 dB | 0.1 % |
| Vowels sing the pad | −0.8 dB | 0.1 % |
| Lead plays the drums | −1.3 dB | 0.2 % |
| Harmonic blooms | −0.3 dB | 6.1 % |
| Tape-ish codec | −0.1 dB | 0.1 % |

These numbers measure harshness, not taste. Listening is still the real test.

## Limits and next steps

- The prototype is mono and has 2048 samples of latency (about 46 ms at 44.1 kHz).
- The groove clock is an internal counter that starts with the built-in loops.
- **Plugin port:** all the DSP lives in one `MoshEngine` class (inside the `dsp-src` script in `prototype/index.html`) with no allocation in the hot path. It maps directly onto a JUCE or nih-plug processor:
  - A becomes the main bus and B a sidechain.
  - Report 2048 samples of latency.
  - Drive the groove clock from the host's PPQ position.
  - Seed the random number generator per grid step from the transport, so renders repeat.
