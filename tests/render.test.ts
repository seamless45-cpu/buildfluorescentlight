import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

// The published page is one bundled file. These checks guard the scheduling rules that were the
// cause of the multi-second stalls: an unchanged frame must not repaint, the costly shadow map and
// contact-shading pass must be rationed, and thumbnails must not be encoded synchronously.
const page = readFileSync(new URL('../index.html', import.meta.url), 'utf8')

test('a frame is only drawn when the picture can have changed', () => {
  // Minified names change with the bundle, so match the shape: `if(!x&&y===this.lastDraw...)`.
  assert.match(page, /if\(![\w$]+&&[\w$]+===this\.lastDraw/, 'the loop skips an unchanged frame')
  assert.doesNotMatch(page, /if\(this\.software\)\{const key=/, 'the skip is no longer limited to software rendering')
})

test('the sun shadow map is rebuilt on its own schedule, not every frame', () => {
  assert.match(page, /shadow\.autoUpdate=!1/, 'sun shadows are on manual update')
  assert.match(page, /needsUpdate=!0/, 'and a path marks them dirty')
})

test('every frame is antialiased, with the costly taps reserved for still frames', () => {
  // The multisampled target is the only thing that antialiases the picture, so it is not optional:
  // skipping it on motion frames (or on software renderers) is what made the image look jagged.
  assert.match(page, /samples:4/, 'the scene is drawn into a 4x multisampled target')
  // The per-pixel occlusion and bloom taps are the expensive part, and those *are* rationed.
  assert.match(page, /this\.software\|\|![\w$]+\.ready\|\|[\w$]+\|\|this\.auto<\.85\|\|[\w$]+\.settings\.quality<\.79/, 'costly taps only on still, full-quality frames')
  assert.match(page, /CHEAP:1/, 'and a cheap variant exists for the rest')
})

test('the opening screen compiles the programs before the player can move', () => {
  // The compile step is the one long task in the app; it belongs behind the boot screen, on a
  // frame whose picture is about to be covered anyway.
  assert.match(page, /finish\.prepare\(this\.renderer,this\.scene,this\.camera\)/, 'the first frame prewarms the full pass')
  assert.match(page, /skipBoot\(\)/, 'and the boot screen can be skipped')
})

test('thumbnails are not encoded to a data URL in the draw path', () => {
  assert.doesNotMatch(page, /toDataURL\("image\/webp"\)/, 'no synchronous WebP encoding')
})

test('shader programs are compiled before the workshop is shown', () => {
  assert.match(page, /this\.prewarm\(\)/, 'construction prewarms the renderer')
  assert.match(page, /\.compile\(this\.scene,this\.camera\)/, 'the prewarm compiles the scene')
})

test('the adaptive scale reacts to real frame times on any renderer', () => {
  assert.match(page, /this\.tune\(t,Math\.min\(400/, 'frame durations feed the adaptive scale')
})
