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

test('contact shading waits for a still frame and a real GPU', () => {
  assert.match(page, /e\.ready&&e\.settings\.quality>=\.79&&this\.auto>\.62&&!h&&!this\.software/, 'post is off while moving and without a GPU')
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
