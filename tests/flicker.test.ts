/*
 * The temporal behaviour of a lamp, checked against measured values from the lighting literature.
 *
 * The 100 Hz modulation is the single most characteristic thing about a magnetically ballasted
 * installation, and it was missing from the model entirely: `rippleDepth` was computed, stored for
 * the sound engine, and never applied to the light. These tests pin the numbers that make it
 * realistic so it cannot silently go missing again.
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { RIPPLE_HZ, rippleAverage, rippleDepth, rippleWave, MAINS_HZ } from '../src/game/physics.ts'

/** IES percent flicker, as the literature reports it: (max-min)/(max+min). */
function percentFlicker(depth: number, samples = 8000) {
  let lo = Infinity
  let hi = -Infinity
  for (let i = 0; i < samples; i++) {
    const v = rippleWave((i / samples) * 0.5, depth)
    lo = Math.min(lo, v)
    hi = Math.max(hi, v)
  }
  return (100 * (hi - lo)) / (hi + lo)
}

test('a healthy magnetic installation modulates about 30%', () => {
  // Measured range for magnetic ballasts is 20-45% (Wilkins et al. 43-50% on the worst surveyed
  // installations; Poplawski & Miller ~30%, IES flicker index ~0.09). The healthy-lamp centre of
  // that band is what the model should produce, not a token few per cent.
  const measured = percentFlicker(rippleDepth(0, 0))
  assert.ok(measured >= 20 && measured <= 45, `expected 20-45%, measured ${measured.toFixed(1)}%`)
})

test('wear and age deepen the modulation, as they do in service', () => {
  const healthy = percentFlicker(rippleDepth(0, 0))
  const aged = percentFlicker(rippleDepth(0.5, 0.7))
  const worn = percentFlicker(rippleDepth(0.9, 0.95))
  assert.ok(aged > healthy, 'a worn ballast and a used lamp should be worse')
  assert.ok(worn > aged)
  // Above roughly 100% the lamp is going out, which is a fault rather than flicker.
  assert.ok(worn < 110, `worn measured ${worn.toFixed(1)}%`)
})

test('the modulation is at twice mains frequency, which is the numbers the literature quotes', () => {
  assert.equal(RIPPLE_HZ, MAINS_HZ * 2)
  // 50 Hz mains gives 100 Hz light, 60 Hz gives 120 Hz.
  assert.equal(RIPPLE_HZ, 100)
})

test('a frame integrates the waveform rather than point-sampling it', () => {
  // A 16.7 ms frame spans 1.67 cycles of a 100 Hz waveform. Sampling one instant per frame aliases
  // against the frame rate, which is what made a running lamp jitter frame to frame. Averaging over
  // the interval is what an eye (and a camera with any exposure time) actually does.
  const depth = rippleDepth(0, 0)
  let lo = Infinity
  let hi = -Infinity
  for (let f = 0; f < 400; f++) {
    const v = rippleAverage(f / 60, 1 / 60, depth)
    lo = Math.min(lo, v)
    hi = Math.max(hi, v)
  }
  // The integrated value should sit near the mean and move little between frames.
  assert.ok(lo > 0.85, `integrated floor ${lo.toFixed(3)} should stay near the mean`)
  assert.ok(hi < 1.15, `integrated ceiling ${hi.toFixed(3)} should stay near the mean`)
})

test('a frame covering exactly one cycle returns the mean', () => {
  const depth = rippleDepth(0, 0)
  const v = rippleAverage(3.14159, 1 / RIPPLE_HZ, depth, )
  assert.ok(Math.abs(v - 1) < 0.01, `one-cycle average should be 1, got ${v.toFixed(4)}`)
})

test('electronic gear is quiet: no ripple under about 12%', () => {
  // Electronic ballasts run at 20-60 kHz and leave a small residual at 100 Hz (measured 0-12%,
  // typically below 7%). The model gives them no ripple at all, which is the right end of that.
  const magnetic = rippleDepth(0, 0)
  assert.ok(magnetic > 0.2)
  // A depth of zero must be exactly neutral, not merely small.
  for (let i = 0; i < 50; i++) assert.equal(rippleWave(i / 50, 0), 1)
})

test('the waveform never goes negative, however deep the modulation', () => {
  for (const depth of [0.3, 0.6, 0.8, 1.2]) {
    for (let i = 0; i < 1000; i++) {
      const v = rippleWave(i / 1000, depth)
      assert.ok(v > 0 && v < 3, `depth ${depth} produced ${v}`)
    }
  }
})
