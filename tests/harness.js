// Offline harness: loads the DSP engine and the built-in loops straight out of prototype/index.html,
// so the measurements always run against exactly the code the page runs.
const fs = require('fs');
const path = require('path');

const HTML_PATH = process.env.HTML || path.join(__dirname, '..', 'prototype', 'index.html');
const html = fs.readFileSync(HTML_PATH, 'utf8');

const dspSrc = html.match(/<script id="dsp-src" type="text\/plain">([\s\S]*?)<\/script>/)[1];
const { MoshEngine, FFT } = new Function(dspSrc + '\nreturn { MoshEngine, FFT };')();

const uiStart = html.indexOf('const LOOP_SECONDS'), uiEnd = html.indexOf('// ---------- audio graph');
const U = new Function('let ctx = null;' + html.slice(uiStart, uiEnd) +
  '\nreturn { GEN, PRESETS, keyFrames, BLOCKS, corruptProb, toneHz, SCALES };')();

const SR = 48000, N = 2048;

const loops = {};
const gen = (kind) => loops[kind] || (loops[kind] = U.GEN[kind](SR));

// Same mapping as collectParams() in the page, but from a preset object instead of the DOM.
function params(p, gain = 1) {
  const scale = U.SCALES[p.scale];
  return {
    type: 'params',
    m: +p.m, pm: +p.pm, snap: +p.snap, detail: +p.detail, amount: +p.amt,
    root: +p.root, scaleMask: scale.reduce((a, s) => a | (1 << s), 0),
    keyInt: U.keyFrames(+p.key), glide: +p.glide, residual: p.rep * p.rep, lock: +p.lock,
    vec: +p.vec, vecMode: +p.vecMode, ab: +p.ab,
    sync: !!p.sync, bpm: +p.bpm, keyDiv: +p.keyDiv, gridDiv: +p.grid,
    adpcmOn: !!p.adOn, corMode: +p.corMode, corrupt: U.corruptProb(+p.cor), corGate: +p.gate,
    adTone: U.toneHz(+p.tone), blockSize: U.BLOCKS[+p.blk], adpcmMix: +p.adMix,
    tame: !!p.tame, wet: +p.wet, gain,
  };
}

// Render a preset over its 8 s loops. events: [[seconds, message], ...] sent at that time.
function render(p, events = [], overrides = {}) {
  const A = gen(p.srcA), B = gen(p.srcB);
  const e = new MoshEngine(SR);
  e.message({ ...params(p), ...overrides });
  const out = new Float32Array(A.length);
  for (let s = 0; s < A.length; s += 128) {
    for (const [t, msg] of events) { const at = Math.round(t * SR); if (at >= s && at < s + 128) e.message(msg); }
    e.process(A.subarray(s, s + 128), B.subarray(s, s + 128), out.subarray(s, s + 128), 128);
  }
  return { out, engine: e, A, B };
}

const fft = new FFT(N);
// level (dBFS RMS), share of energy above 5 kHz, spectral flatness (0 tonal … 1 noise), big sample jumps per second
function metrics(x) {
  let hf = 0, tot = 0, flat = 0, frames = 0, rms = 0, jumps = 0;
  for (let i = 1; i < x.length; i++) { rms += x[i] * x[i]; if (Math.abs(x[i] - x[i - 1]) > 0.25) jumps++; }
  const re = new Float64Array(N), im = new Float64Array(N), hfBin = 5000 / SR * N;
  for (let s = 0; s + N <= x.length; s += N / 2) {
    for (let j = 0; j < N; j++) { re[j] = x[s + j] * (0.5 - 0.5 * Math.cos(2 * Math.PI * j / N)); im[j] = 0; }
    fft.forward(re, im);
    let lg = 0, e = 0;
    for (let k = 1; k < N / 2; k++) { const p = re[k] * re[k] + im[k] * im[k] + 1e-12; e += p; tot += p; if (k > hfBin) hf += p; lg += Math.log(p); }
    if (e > 1e-6) { flat += Math.exp(lg / (N / 2 - 1)) / (e / (N / 2 - 1)); frames++; }
  }
  return { rmsDb: 10 * Math.log10(rms / x.length + 1e-12), hf: 100 * hf / tot, flatness: flat / frames, jumpsPerSec: jumps / (x.length / SR) };
}

const seconds = (x, a, b) => x.subarray(Math.round(a * SR), Math.round(b * SR));

module.exports = { MoshEngine, FFT, U, SR, N, gen, params, render, metrics, seconds };
