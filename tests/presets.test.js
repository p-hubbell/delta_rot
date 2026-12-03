// Measures every preset against its dry input, then checks the properties the engine is meant to keep.
// Run: node tests/presets.test.js   (exits non-zero if a check fails)
const { MoshEngine, U, SR, N, gen, render, params, metrics, seconds } = require('./harness');

const failures = [];
const check = (ok, msg) => { if (!ok) failures.push(msg); };

// 1. Preset table (skip the first second: warm-up; output is delayed by N samples)
const rows = [];
for (const name in U.PRESETS) {
  const p = U.PRESETS[name];
  const { out, A } = render(p);
  const wet = metrics(out.subarray(N + SR)), dry = metrics(A.subarray(SR, A.length - N));
  const level = wet.rmsDb - dry.rmsDb;
  rows.push({
    preset: name,
    'level vs dry (dB)': level.toFixed(1),
    'energy >5 kHz (%)': `${wet.hf.toFixed(1)} (dry ${dry.hf.toFixed(1)})`,
    flatness: `${wet.flatness.toFixed(3)} (dry ${dry.flatness.toFixed(3)})`,
    'jumps/s': wet.jumpsPerSec.toFixed(0),
  });
  if (!name.startsWith('Raw')) {
    check(wet.hf < 10, `${name}: ${wet.hf.toFixed(1)}% of energy above 5 kHz (limit 10%)`);
    check(Math.abs(level) < 3, `${name}: level ${level.toFixed(1)} dB vs dry (limit ±3 dB)`);
    check(wet.flatness < 0.05, `${name}: flatness ${wet.flatness.toFixed(3)} (limit 0.05)`);
  }
}
console.table(rows);

// 2. Transparency: motion from A, no glitches, no codec -> output is the input delayed by N (through the DC blocker)
{
  const p = U.PRESETS['Transparent'];
  const { out, A } = render(p);
  let x1 = 0, y1 = 0, err = 0, ref = 0;
  for (let i = 0; i < A.length; i++) {
    const x = i >= N ? A[i - N] : 0, y = x - x1 + 0.995 * y1; x1 = x; y1 = y;
    if (i > SR) { err += (out[i] - y) ** 2; ref += y * y; }
  }
  const snr = 10 * Math.log10(ref / err);
  console.log(`Transparent preset reconstruction: ${snr.toFixed(1)} dB SNR`);
  check(snr > 120, `Transparent preset: SNR ${snr.toFixed(1)} dB (expected > 120)`);
}

// 3. Stress: every preset with motion, glitches and corruption maxed must stay finite and bounded
{
  let bad = 0, peak = 0;
  for (const name in U.PRESETS) {
    const p = { ...U.PRESETS[name], amt: 2, vec: 1, ab: 1, cor: 1 };
    const { out } = render(p, [[1, { type: 'mosh', on: true }], [3, { type: 'mosh', on: false }], [4, { type: 'bloom', on: true }], [6, { type: 'bloom', on: false }]]);
    for (const v of out) { if (!Number.isFinite(v)) bad++; peak = Math.max(peak, Math.abs(v)); }
  }
  console.log(`Stress test: ${bad} non-finite samples, peak ${peak.toFixed(3)}`);
  check(bad === 0, `Stress test: ${bad} non-finite samples`);
  check(peak <= 1, `Stress test: peak ${peak.toFixed(3)} exceeds full scale`);
}

if (failures.length) { console.error('\nFAILED:\n  ' + failures.join('\n  ')); process.exit(1); }
console.log('\nAll preset checks passed.');
