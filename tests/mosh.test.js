// Checks that holding MOSH is audible in every preset, without ducking the level or adding harshness.
// Run: node tests/mosh.test.js   (exits non-zero if a check fails)
const { U, SR, render, metrics, seconds } = require('./harness');

const failures = [];
const check = (ok, msg) => { if (!ok) failures.push(msg); };
const on = { type: 'mosh', on: true }, off = { type: 'mosh', on: false };
const noCodec = { corrupt: 0 };            // codec damage is random; leave it out so the comparison is about MOSH

// difference between two renders over [a, b), relative to the reference (−120 dB = identical)
function diffDb(x, ref, a, b) {
  let d = 0, r = 0;
  for (let i = Math.round(a * SR); i < b * SR; i++) { d += (x[i] - ref[i]) ** 2; r += ref[i] ** 2; }
  return 10 * Math.log10(d / r + 1e-12);
}

const rows = [];
for (const name in U.PRESETS) {
  if (name.startsWith('Raw')) continue;
  const p = U.PRESETS[name];
  const ref = render(p, [], noCodec).out;
  const short = render(p, [[2.5, on], [3.5, off]], noCodec).out;     // 1 s, inside one bar
  const across = render(p, [[3.5, on], [4.6, off]], noCodec).out;    // crosses the bar line at 4 s
  const held = render(p, [[2.6, on], [4.6, off]], noCodec).out;      // 2 s hold, measured 2.8–4.6 s
  const a = metrics(seconds(ref, 2.8, 4.6)), b = metrics(seconds(held, 2.8, 4.6));
  const dShort = diffDb(short, ref, 2.5, 4.5), dAcross = diffDb(across, ref, 3.5, 5.5);
  rows.push({
    preset: name,
    '1 s hold mid-bar (dB)': dShort.toFixed(1),
    'hold across bar (dB)': dAcross.toFixed(1),
    'level change (dB)': (b.rmsDb - a.rmsDb).toFixed(1),
    'energy >5 kHz (%)': `${a.hf.toFixed(1)} → ${b.hf.toFixed(1)}`,
  });
  check(dShort > -20, `${name}: a 1 s MOSH hold is nearly inaudible (${dShort.toFixed(1)} dB)`);
  check(Math.abs(b.rmsDb - a.rmsDb) < 4, `${name}: MOSH changes the level by ${(b.rmsDb - a.rmsDb).toFixed(1)} dB (limit ±4)`);
  check(b.hf < 10, `${name}: ${b.hf.toFixed(1)}% of energy above 5 kHz while held (limit 10%)`);
}
console.table(rows);
console.log('Differences are relative to the same render without MOSH: −120 dB = identical, ~0 dB = as loud as the signal.');

if (failures.length) { console.error('\nFAILED:\n  ' + failures.join('\n  ')); process.exit(1); }
console.log('\nAll MOSH checks passed.');
