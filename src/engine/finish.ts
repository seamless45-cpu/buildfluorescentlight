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
  vec3 positionAt(vec2 uv) {
    float d=texture2D(depth,uv).r;
    float z=(clip.x*clip.y)/((clip.x-clip.y)*d+clip.y);
    return vec3((uv*2.-1.)*tangent*z,-z);
  }
  void main(){
    vec3 p=positionAt(coord);
    vec3 norm=normalize(cross(dFdx(p),dFdy(p)));
    vec3 src=texture2D(picture,coord).rgb;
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
    src+=vec3(.002,.003,.004);
    gl_FragColor=vec4(src,1.);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`
export class Finish {
  private scene = new T.Scene()
  private camera = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1)
  private target: T.WebGLRenderTarget
  private material: T.ShaderMaterial
  private quad: T.Mesh
  constructor(renderer: T.WebGLRenderer, software = false) {
    const hdr =
      renderer.extensions.has('EXT_color_buffer_float') || renderer.extensions.has('EXT_color_buffer_half_float')
    this.target = new T.WebGLRenderTarget(1, 1, {
      depthTexture: new T.DepthTexture(1, 1),
      samples: software ? 0 : 4,
      ...(hdr ? { type: T.HalfFloatType } : { colorSpace: T.SRGBColorSpace }),
    })
    const defines: Record<string, number> = { SAMPLES: software ? 12 : 10 }
    if (software) defines.FILTER_EDGES = 1
    if (!hdr) defines.LDR = 1
    this.material = new T.ShaderMaterial({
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
    this.quad = new T.Mesh(new T.PlaneGeometry(2, 2), this.material)
    this.scene.add(this.quad)
  }
  /** Compile the post-process shader ahead of time, so the first still frame does not stall. */
  prepare(renderer: T.WebGLRenderer) {
    renderer.compile(this.scene, this.camera)
  }
  draw(renderer: T.WebGLRenderer, scene: T.Scene, camera: T.PerspectiveCamera) {
    const w = renderer.domElement.width,
      h = renderer.domElement.height,
      tan = Math.tan((camera.fov * Math.PI) / 360)
    this.target.setSize(w, h)
    this.material.uniforms.clip.value.set(camera.near, camera.far)
    this.material.uniforms.texel.value.set(1 / w, 1 / h)
    this.material.uniforms.tangent.value.set(tan * camera.aspect, tan)
    renderer.setRenderTarget(this.target)
    renderer.render(scene, camera)
    renderer.setRenderTarget(null)
    renderer.render(this.scene, this.camera)
  }
  dispose() {
    this.material.dispose()
    this.quad.geometry.dispose()
    this.target.dispose()
  }
}
