import * as T from 'three'

// Scene is rendered in linear HDR. This pass adds contact shading from the depth buffer and
// highlight glow from over-range pixels, then applies the shared tone curve and exposure.
const fragmentShader = `
  uniform sampler2D picture;
  uniform sampler2D depth;
  uniform sampler2D bloom;
  uniform sampler2D wide;
  uniform float glow;
  uniform vec2 clip;
  uniform vec2 tangent;
  uniform vec2 texel;
  varying vec2 coord;

  // Rebuild the view-space point behind a pixel, so occlusion can be measured in metres rather
  // than in screen space. Only the full variant samples the depth buffer.
  #ifndef CHEAP
  vec3 positionAt(vec2 uv) {
    float d=texture2D(depth,uv).r;
    float z=(clip.x*clip.y)/((clip.x-clip.y)*d+clip.y);
    return vec3((uv*2.-1.)*tangent*z,-z);
  }
  #endif

  uniform vec3 adapt;

  void main(){
    vec3 src=texture2D(picture,coord).rgb;

    #ifndef CHEAP
      vec3 p=positionAt(coord);
      vec3 norm=normalize(cross(dFdx(p),dFdy(p)));
      /*
       * A *diagonal* tent on edges, not a plus.
       *
       * The filter used to average the four axial neighbours at one texel. On a stair-step — which
       * is what every edge in an unfiltered render is — the pixels on the axis are either both
       * inside the edge or both outside it, so the axial average barely changes and the step
       * survives. It also smeared a 1-pixel-wide fringe along every silhouette, which is the thin
       * halo that reads as a rendering artifact. Sampling the four diagonals at 0.85 texel catches
       * the corner of each step, and the weight is kept low so it softens rather than blurs: a
       * genuine edge stays an edge, a jagged one stops looking like a staircase.
       */
      #ifdef FILTER_EDGES
        vec2 diag=texel*.85;
        vec3 l=texture2D(picture,coord-vec2(diag.x,diag.y)).rgb;
        vec3 r=texture2D(picture,coord+vec2(diag.x,diag.y)).rgb;
        vec3 t=texture2D(picture,coord+vec2(diag.x,-diag.y)).rgb;
        vec3 b=texture2D(picture,coord-vec2(diag.x,-diag.y)).rgb;
        vec3 range=min(max(max(l,r),max(t,b)),vec3(1.))-min(min(l,r),min(t,b));
        float edge=smoothstep(.045,.22,dot(range,vec3(.3,.6,.1)));
        src=mix(src,(l+r+t+b)*.25,edge*.3);
      #endif
      float radius=min(.72,-p.z*.083);
      float occ=0.;
      vec2 stepDir=vec2(.951,.309);
      float noise=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.0671,.00584))));
      for(int j=0; j<SAMPLES;j++){
        float f=(float(j)+.7+noise*.35)/float(SAMPLES);
        vec2 d=stepDir*(.04+.96*f*f);
        vec2 uv=coord+d*radius/(tangent*(-p.z)*2.);
        vec3 delta=positionAt(uv)-p;
        float dist=length(delta)+.00001;
        occ+=max(dot(norm,delta)/dist-.066,0.)*max(0.,1.-dist/radius);
        stepDir=mat2(-.7374,.6755,-.6755,-.7374)*stepDir;
      }
      /*
       * Occlusion fades out on luminance, and the fade is wide.
       *
       * It used to switch on between 0.48 and 0.95 of the linear value, all in one step, so every
       * surface just below the threshold received the full darkening and every one just above got
       * none. On a smooth gradient that is a visible contour — a hard seam across a wall that has no
       * seam on it, and with the terminator of each lamp crossing the room, a band that *moves*.
       * That is the single most artifact-looking thing in the pass. The ramp is now three times
       * wider and starts darker, so the transition is spread over most of the tonal range and the
       * occlusion reads as soft contact shadow instead of a cut-out.
       */
      float ao=clamp(1.-occ*(3./float(SAMPLES)),.36,1.);
      src*=mix(vec3(ao),vec3(1.),smoothstep(.30,1.05,src));
      src=src*(.82+.33*smoothstep(.0,.65,src))+glow*(texture2D(bloom,coord).rgb+texture2D(wide,coord).rgb*1.4);
    #else
      // The cheap variant exists for software rasterisers. It keeps the same tone curve, so a
      // frame drawn this way matches the full picture rather than popping when the pass changes.
      src=src*(.82+.33*smoothstep(.0,.65,src))+glow*(texture2D(bloom,coord).rgb+texture2D(wide,coord).rgb*1.4);
    #endif

    src+=vec3(.002,.003,.004);
    // Chromatic adaptation, done here because this pass owns its shader. The lamps are physically
    // accurate and the eye is what discounts an illuminant, so the correction belongs on the
    // finished image, not in the light. The adapt gain is applied per channel before tone mapping so
    // the shoulder still rolls off the adapted values.
    src*=adapt;
    gl_FragColor=vec4(src,1.);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`

// The bloom is its own chain so that it can be switched off without touching the tone curve: a
// bright-pass keeps only what is above the range the display can show, and a separable Gaussian
// spreads it. The taps are the same ones the old in-loop halo used, so the look of the glow is
// unchanged — what changed is that it can now be absent.
const brightShader = `
  uniform sampler2D picture;
  uniform vec2 texel;
  varying vec2 coord;
  void main(){
    vec3 c=vec3(0.);
    // A five-tap cross at half resolution, so the pass costs a quarter of the pixels.
    // An 8-bit target cannot store anything above white, so the threshold comes down and the
    // result is scaled back up to stand in for the missing range. Both variants end up glowing
    // by a similar amount, which is what stops the look changing with the machine.
    /*
     * Where the glow starts, and how much range above it survives.
     *
     * The tube shader drives the arc at about 3.7x white, so a *lit* lamp is several times over the
     * display range while a merely bright surface is just under 1. The old PEAK of 2.4 clipped the
     * lamps off partway: a freshly struck tube and a tired one both came out at the same blown-out
     * value, and the bloom stopped carrying any information about how bright the lamp was. Raising
     * the ceiling keeps the difference, and a higher threshold keeps ordinary white walls — which
     * are at or below 1 — from blooming at all, so only the lamps glow.
     *
     * The 8-bit fallback cannot store above 1, so it has to fold the range down instead: the
     * threshold drops and the gain stands in for the missing headroom. That was already the intent,
     * but with PEAK 1 the composite came out a third as bright as the HDR path, which is why bloom
     * looked different depending on the machine.
     */
    #ifdef LDR
      #define THRESH .78
      #define GAIN 4.6
      #define PEAK 1.
    #else
      #define THRESH 1.15
      #define GAIN 1.
      #define PEAK 6.5
    #endif
    #define TAP(uv) min(max(texture2D(picture,uv).rgb-THRESH,vec3(0.)),vec3(PEAK))*GAIN
    /*
     * The taps are spaced by *this* target's texel, not the source's.
     *
     * texel is 1/sourceWidth, but this pass writes at half that resolution, so one of its pixels
     * already covers two source texels. Sampling +/-1 source texel around the centre therefore
     * landed inside the same output pixel's footprint — the cross collapsed onto the centre tap and
     * the "bright pass" was in practice a point sample. It is now one output texel, so the four
     * neighbours are the four that matter, and the weights are a proper 3x3 bilinear tent rather
     * than a lopsided 2/1 cross.
     */
    vec2 step = texel * 1.;
    c+=TAP(coord)*4.;
    c+=TAP(coord+vec2(step.x,0.))*2.;
    c+=TAP(coord-vec2(step.x,0.))*2.;
    c+=TAP(coord+vec2(0.,step.y))*2.;
    c+=TAP(coord-vec2(0.,step.y))*2.;
    c+=TAP(coord+step)*1.;
    c+=TAP(coord-step)*1.;
    c+=TAP(coord+vec2(step.x,-step.y))*1.;
    c+=TAP(coord+vec2(-step.x,step.y))*1.;
    gl_FragColor=vec4(c/16.,1.);
  }
`
const blurShader = `
  uniform sampler2D picture;
  uniform vec2 direction;
  varying vec2 coord;
  void main(){
    /*
     * Five taps at 0, +/-1.4, +/-3.3 texels, Gaussian weighted (sigma ~2.4 texels).
     *
     * The previous kernel sampled only at 0, +/-4 and +/-9.5 texels. Wide taps with nothing between
     * them do not blur, they *ring*: each output pixel is a weighted sum of samples from three
     * widely separated places, so a bright point becomes a bright dot with a detached ring around
     * it instead of a soft falloff. That is the "odd" bloom — a hard-edged halo with a dark gap
     * inside it, and it gets worse the smaller the target.
     *
     * The taps now sit close enough together to overlap, so the result is a continuous spread. The
     * radius is smaller, but the blur runs at half resolution and is then bilinearly upsampled,
     * which buys the reach back smoothly instead of in rings.
     */
    vec3 c=texture2D(picture,coord).rgb*.3249;
    c+=(texture2D(picture,coord+direction*1.4).rgb+texture2D(picture,coord-direction*1.4).rgb)*.2543;
    c+=(texture2D(picture,coord+direction*3.3).rgb+texture2D(picture,coord-direction*3.3).rgb)*.0833;
    gl_FragColor=vec4(c,1.);
  }
`
/**
 * The finish pass: every frame is drawn into a multisampled linear target and resolved to the
 * canvas by this pass.
 *
 * Multisampling used to be part of the "still frame" look only — moving frames were drawn straight
 * to an antialias-free canvas — so the picture was at its most jagged exactly when the eye was
 * following motion, which is what "aliasing" looked like. The scene now always goes through the
 * target; the only thing that varies by machine is how much of the (per-pixel) shading runs.
 */
export class Finish {
  private scene = new T.Scene()
  private camera = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1)
  private target: T.WebGLRenderTarget
  /** Half-resolution pair: one bright-pass then one blur step per axis. */
  private bright: T.WebGLRenderTarget
  private blurA: T.WebGLRenderTarget
  private blurB: T.WebGLRenderTarget
  /**
   * The wide chain, at quarter resolution. Bloom is two Gaussians added together — a tight core for
   * the tube itself and a broad halo for the light it throws — which is how the effect is built
   * everywhere it looks right. One small kernel alone gives either a hard rim or no spread at all.
   * The second level is a quarter of the pixels and reaches four times as far for the same tap
   * spacing, so the halo costs a sixteenth of what it would at full resolution.
   */
  private wideA: T.WebGLRenderTarget
  private wideB: T.WebGLRenderTarget
  private brightPass: T.ShaderMaterial
  private blur: T.ShaderMaterial
  private empty: T.DataTexture
  private full: T.ShaderMaterial
  private fast: T.ShaderMaterial
  private quad: T.Mesh
  /** Set once the cheap material is the one bound, so material swaps are avoided per frame. */
  private cheap = false
  /**
   * What the quad is actually holding. The bloom chain swaps the quad onto its own materials, so
   * `cheap` alone stopped describing the quad the moment bloom ran: on the next frame the flag had
   * not changed and the finish pass was never re-bound, leaving the screen drawn by a bloom shader.
   */
  private bound: T.Material | null = null
  constructor(renderer: T.WebGLRenderer, software = false) {
    const hdr =
      renderer.extensions.has('EXT_color_buffer_float') || renderer.extensions.has('EXT_color_buffer_half_float')
    // Software rasterisers never read depth here (their variant is the cheap one), so they get a
    // plain depth buffer and skip the per-frame depth resolve that a depth texture would need.
    const depth = software ? {} : { depthTexture: new T.DepthTexture(1, 1) }
    this.target = new T.WebGLRenderTarget(1, 1, {
      ...depth,
      // Four samples resolve the stair-steps on every edge in the scene, on every frame.
      samples: 4,
      ...(hdr ? { type: T.HalfFloatType } : { colorSpace: T.SRGBColorSpace }),
    })
    // A one-pixel black texture for the off state. When bloom is off the finish pass samples this
    // instead of a render target, so nothing about the shader or the tone curve changes at the
    // toggle — the glow term simply reads black. That is what keeps the switch from popping.
    this.empty = new T.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1)
    this.empty.needsUpdate = true
    const bloomTarget = () =>
      new T.WebGLRenderTarget(1, 1, { ...(hdr ? { type: T.HalfFloatType } : { colorSpace: T.SRGBColorSpace }) })
    this.bright = bloomTarget()
    this.blurA = bloomTarget()
    this.blurB = bloomTarget()
    this.wideA = bloomTarget()
    this.wideB = bloomTarget()
    this.brightPass = new T.ShaderMaterial({
      uniforms: { picture: { value: this.target.texture }, texel: { value: new T.Vector2() } },
      defines: hdr ? {} : { LDR: 1 },
      depthTest: false,
      depthWrite: false,
      vertexShader: `varying vec2 coord;void main(){coord=uv;gl_Position=vec4(position.xy,0.,1.);}`,
      fragmentShader: brightShader,
    })
    this.blur = new T.ShaderMaterial({
      uniforms: { picture: { value: this.bright.texture }, direction: { value: new T.Vector2() } },
      depthTest: false,
      depthWrite: false,
      vertexShader: `varying vec2 coord;void main(){coord=uv;gl_Position=vec4(position.xy,0.,1.);}`,
      fragmentShader: blurShader,
    })
    const make = (defines: Record<string, number>) =>
      new T.ShaderMaterial({
        uniforms: {
          picture: { value: this.target.texture },
          depth: { value: this.target.depthTexture },
          bloom: { value: this.empty },
          wide: { value: this.empty },
          glow: { value: 0 },
          adapt: { value: new T.Vector3(1, 1, 1) },
          clip: { value: new T.Vector2() },
          tangent: { value: new T.Vector2() },
          texel: { value: new T.Vector2() },
        },
        defines,
        depthWrite: false,
        depthTest: false,
        vertexShader: `varying vec2 coord;void main(){coord=uv;gl_Position=vec4(position.xy,0.,1.);}`,
        fragmentShader,
      })
    /*
     * Samples are the per-pixel occlusion taps, the costly part: each one reconstructs a world
     * position from the depth buffer and compares it against a surface normal, so ten of them is by
     * far the most expensive thing in the frame that is not the scene itself.
     *
     * Six is where the difference stops being visible. The taps are spread by a rotated low-
     * discrepancy sequence and the result is clamped, so the noise at six is below the grain the
     * tone curve already adds; ten was buying accuracy nobody can see at the cost of two thirds
     * more depth fetches per pixel. The full pass keeps the edge filter and the bloom; the cheap
     * one is the tone curve alone.
     */
    this.full = make({
      SAMPLES: 6,
      FILTER_EDGES: 1,
      ...(hdr ? {} : { LDR: 1 }),
    })
    this.fast = make({ CHEAP: 1, ...(hdr ? {} : { LDR: 1 }) })
    this.quad = new T.Mesh(new T.PlaneGeometry(2, 2), this.full)
    this.bound = this.full
    this.scene.add(this.quad)
  }
  /** Compile everything the pass needs, against the target it will actually draw into. */
  prepare(renderer: T.WebGLRenderer, scene: T.Scene, camera: T.Camera) {
    // Programs are keyed by the active render target: compiling against the canvas would build a
    // second, unused set of shaders and leave the first real frame to compile the ones it needs.
    renderer.setRenderTarget(this.target)
    renderer.compile(scene, camera)
    // Both variants: the cheap one is used on the very next frame after a hand-over, and compiling
    // it there would put a stall exactly where the player has just started looking at the room.
    for (const material of [this.full, this.fast]) {
      this.bind(material)
      renderer.compile(this.scene, this.camera)
    }
    // The bloom chain runs against its own targets, and it is off by default, so without this the
    // first frame after the player enables it would compile three programs mid-turn and hitch.
    for (const [material, target] of [
      [this.brightPass, this.bright],
      [this.blur, this.blurA],
      [this.blur, this.wideA],
    ] as const) {
      this.bind(material)
      renderer.setRenderTarget(target)
      renderer.compile(this.scene, this.camera)
    }
    renderer.setRenderTarget(this.target)
    this.bind(this.cheap ? this.fast : this.full)
    renderer.setRenderTarget(null)
  }
  /** Put a material on the resolve quad, skipping the assignment when it is already there. */
  private bind(material: T.Material) {
    if (this.bound === material) return
    this.quad.material = material
    this.bound = material
  }
  /** True when this frame draws the reduced variant, so a caller can predict the cost. */
  get cheapPass() {
    return this.cheap
  }
  draw(
    renderer: T.WebGLRenderer,
    scene: T.Scene,
    camera: T.PerspectiveCamera,
    cheap = false,
    bloom = false,
    adapt?: T.Vector3,
  ) {
    const w = renderer.domElement.width,
      h = renderer.domElement.height,
      tan = Math.tan((camera.fov * Math.PI) / 360),
      material = cheap ? this.fast : this.full
    this.cheap = cheap
    this.bind(material)
    // Reallocating a multisampled target throws its buffers away, so only touch the size when it
    // has really changed.
    if (this.target.width !== w || this.target.height !== h) this.target.setSize(w, h)
    if (adapt) material.uniforms.adapt.value.copy(adapt)
    material.uniforms.clip.value.set(camera.near, camera.far)
    material.uniforms.texel.value.set(1 / w, 1 / h)
    material.uniforms.tangent.value.set(tan * camera.aspect, tan)
    renderer.setRenderTarget(this.target)
    renderer.render(scene, camera)
    if (bloom) this.glow(renderer, w, h)
    for (const material of [this.full, this.fast]) {
      material.uniforms.bloom.value = bloom ? this.blurB.texture : this.empty
      material.uniforms.wide.value = bloom ? this.wideB.texture : this.empty
      material.uniforms.glow.value = bloom ? 1 : 0
    }
    renderer.setRenderTarget(null)
    renderer.render(this.scene, this.camera)
  }
  /**
   * Bright-pass, then a blur along each axis. Everything is at half resolution: the glow is
   * low-frequency by definition, so the extra detail would never be seen.
   */
  private glow(renderer: T.WebGLRenderer, w: number, h: number) {
    const bw = Math.max(1, Math.floor(w / 2)),
      bh = Math.max(1, Math.floor(h / 2))
    for (const t of [this.bright, this.blurA, this.blurB]) if (t.width !== bw || t.height !== bh) t.setSize(bw, bh)
    this.bind(this.brightPass)
    // The bright pass writes at half resolution, so its tap spacing is measured in output texels.
    this.brightPass.uniforms.texel.value.set(1 / bw, 1 / bh)
    renderer.setRenderTarget(this.bright)
    renderer.render(this.scene, this.camera)
    this.bind(this.blur)
    this.blur.uniforms.picture.value = this.bright.texture
    this.blur.uniforms.direction.value.set(1 / bw, 0)
    renderer.setRenderTarget(this.blurA)
    renderer.render(this.scene, this.camera)
    this.blur.uniforms.picture.value = this.blurA.texture
    this.blur.uniforms.direction.value.set(0, 1 / bh)
    renderer.setRenderTarget(this.blurB)
    renderer.render(this.scene, this.camera)
    /*
     * The wide halo: the same separable blur run again on the already-blurred half-resolution
     * result, at quarter resolution. Downsampling is itself a blur, so the second level reaches
     * roughly four times as far for the same number of taps — a wide soft halo for almost nothing.
     * The composite adds both levels.
     */
    const qw = Math.max(1, Math.floor(w / 4)),
      qh = Math.max(1, Math.floor(h / 4))
    for (const t of [this.wideA, this.wideB]) if (t.width !== qw || t.height !== qh) t.setSize(qw, qh)
    this.blur.uniforms.picture.value = this.blurB.texture
    this.blur.uniforms.direction.value.set(1 / qw, 0)
    renderer.setRenderTarget(this.wideA)
    renderer.render(this.scene, this.camera)
    this.blur.uniforms.picture.value = this.wideA.texture
    this.blur.uniforms.direction.value.set(0, 1 / qh)
    renderer.setRenderTarget(this.wideB)
    renderer.render(this.scene, this.camera)
    // Put the finish quad back on its own material before the caller draws it.
    this.bind(this.cheap ? this.fast : this.full)
  }
  dispose() {
    this.full.dispose()
    this.fast.dispose()
    this.brightPass.dispose()
    this.blur.dispose()
    for (const t of [this.bright, this.blurA, this.blurB, this.wideA, this.wideB]) t.dispose()
    this.empty.dispose()
    this.quad.geometry.dispose()
    this.target.dispose()
  }
}
