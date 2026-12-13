import * as T from 'three'

// Scene is rendered in linear HDR. This pass adds contact shading from the depth buffer and
// highlight glow from over-range pixels, then applies the shared tone curve and exposure.
const fragmentShader = `
  uniform sampler2D picture;
  uniform sampler2D depth;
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

  void main(){
    vec3 src=texture2D(picture,coord).rgb;

    #ifndef CHEAP
      vec3 p=positionAt(coord);
      vec3 norm=normalize(cross(dFdx(p),dFdy(p)));
      #ifdef FILTER_EDGES
        vec3 l=texture2D(picture,coord-vec2(texel.x,0.)).rgb;
        vec3 r=texture2D(picture,coord+vec2(texel.x,0.)).rgb;
        vec3 t=texture2D(picture,coord+vec2(0.,texel.y)).rgb;
        vec3 b=texture2D(picture,coord-vec2(0.,texel.y)).rgb;
        vec3 range=min(max(max(l,r),max(t,b)),vec3(1.))-min(min(l,r),min(t,b));
        float edge=smoothstep(.025,.15,dot(range,vec3(.3,.6,.1)));
        src=mix(src,(l+r+t+b)*.25,edge*.41);
      #endif
      float radius=min(.72,-p.z*.083);
      float occ=0.;
      vec3 halo=vec3(0.);
      vec2 stepDir=vec2(.951,.309);
      float noise=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.0671,.00584))));
      for(int j=0; j<SAMPLES;j++){
        float f=(float(j)+.7+noise*.35)/float(SAMPLES);
        vec2 d=stepDir*(.04+.96*f*f);
        vec2 uv=coord+d*radius/(tangent*(-p.z)*2.);
        vec3 delta=positionAt(uv)-p;
        float dist=length(delta)+.00001;
        occ+=max(dot(norm,delta)/dist-.066,0.)*max(0.,1.-dist/radius);
        vec3 sampleColor=texture2D(picture,coord+d*texel*29.).rgb;
        #ifdef LDR
          halo+=max(sampleColor-.79,vec3(0.))*(1.-f*.55)*7.;
        #else
          halo+=min(max(sampleColor-1.05,vec3(0.)),vec3(2.4))*(1.-f*.55);
        #endif
        stepDir=mat2(-.7374,.6755,-.6755,-.7374)*stepDir;
      }
      float ao=clamp(1.-occ*(3./float(SAMPLES)),.36,1.);
      src*=mix(vec3(ao),vec3(1.),smoothstep(.48,.95,src));
      src=src*(.82+.33*smoothstep(.0,.65,src))+halo*(.17/float(SAMPLES));
    #else
      // The cheap variant exists for software rasterisers. It keeps the same tone curve, so a
      // frame drawn this way matches the full picture rather than popping when the pass changes.
      src=src*(.82+.33*smoothstep(.0,.65,src));
    #endif

    src+=vec3(.002,.003,.004);
    gl_FragColor=vec4(src,1.);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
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
  private full: T.ShaderMaterial
  private fast: T.ShaderMaterial
  private quad: T.Mesh
  /** Set once the cheap material is the one bound, so material swaps are avoided per frame. */
  private cheap = false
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
    const make = (defines: Record<string, number>) =>
      new T.ShaderMaterial({
        uniforms: {
          picture: { value: this.target.texture },
          depth: { value: this.target.depthTexture },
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
    // Samples are the per-pixel occlusion taps, the costly part. The full pass also adds a light
    // edge filter and the bloom from over-range pixels; the cheap one is the tone curve alone.
    this.full = make({
      SAMPLES: 10,
      FILTER_EDGES: 1,
      ...(hdr ? {} : { LDR: 1 }),
    })
    this.fast = make({ CHEAP: 1, ...(hdr ? {} : { LDR: 1 }) })
    this.quad = new T.Mesh(new T.PlaneGeometry(2, 2), this.full)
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
      this.quad.material = material
      renderer.compile(this.scene, this.camera)
    }
    this.quad.material = this.cheap ? this.fast : this.full
    renderer.setRenderTarget(null)
  }
  /** True when this frame draws the reduced variant, so a caller can predict the cost. */
  get cheapPass() {
    return this.cheap
  }
  draw(renderer: T.WebGLRenderer, scene: T.Scene, camera: T.PerspectiveCamera, cheap = false) {
    const w = renderer.domElement.width,
      h = renderer.domElement.height,
      tan = Math.tan((camera.fov * Math.PI) / 360),
      material = cheap ? this.fast : this.full
    if (this.cheap !== cheap) {
      this.quad.material = material
      this.cheap = cheap
    }
    // Reallocating a multisampled target throws its buffers away, so only touch the size when it
    // has really changed.
    if (this.target.width !== w || this.target.height !== h) this.target.setSize(w, h)
    material.uniforms.clip.value.set(camera.near, camera.far)
    material.uniforms.texel.value.set(1 / w, 1 / h)
    material.uniforms.tangent.value.set(tan * camera.aspect, tan)
    renderer.setRenderTarget(this.target)
    renderer.render(scene, camera)
    renderer.setRenderTarget(null)
    renderer.render(this.scene, this.camera)
  }
  dispose() {
    this.full.dispose()
    this.fast.dispose()
    this.quad.geometry.dispose()
    this.target.dispose()
  }
}
