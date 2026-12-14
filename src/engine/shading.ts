import * as T from 'three'

type Shader = Parameters<T.Material['onBeforeCompile']>[0]

// Shared one-bounce irradiance volume sampled by every lit surface.
//
// This is a *diffuse* one-bounce term with no shadowing in it, so it is smooth by nature and is
// read back with trilinear filtering. The old 34x13x34 grid cost a full CPU sweep and a 3D upload
// every time a lamp moved; at this spacing the field looks the same and the rebuild is four times
// cheaper.
export const nx = 20,
  ny = 9,
  nz = 20
export const volumeData = new Uint8Array(nx * ny * nz * 4)
export const irradiance = new T.Data3DTexture(volumeData, nx, ny, nz)
irradiance.magFilter = irradiance.minFilter = T.LinearFilter
irradiance.needsUpdate = true
export const volumeScale = new T.Vector3(1 / 32, 1 / 9, 1 / 32)
// Filled per lamp: axis of the tube in view space and the direction it throws its light.
export const tubeAxes = Array.from({ length: 8 }, () => new T.Vector3(1, 0, 0))
export const directions = Array.from({ length: 8 }, () => new T.Vector4(0, -1, 0, 0))
// Kept in step with the light budget: a shorter loop is a cheaper fragment shader.
export const lightBudget = { count: 6 }

// Filmic shoulder: linear through the mid-tones, then a soft roll-off instead of clipping.
// Used by both the direct path and the post-processed path so exposure stays consistent.
T.ShaderChunk.tonemapping_pars_fragment = T.ShaderChunk.tonemapping_pars_fragment.replace(
  'vec3 CustomToneMapping( vec3 color ) { return color; }',
  `vec3 CustomToneMapping( vec3 color ) {
    color *= toneMappingExposure;
    return min( color, vec3( 0.55 ) ) + 0.45 * ( 1.0 - exp( - max( color - 0.55, 0.0 ) / 0.45 ) );
  }`,
)

// Project the shading point onto the emitting length rather than treating a tube as one hot point.
const areaLights = T.ShaderChunk.lights_fragment_begin.replace(
  'pointLight = pointLights[ i ];',
  `pointLight = pointLights[ i ];
  pointLight.position = closestEmitter(pointLight.position, geometryPosition, tubeAxes[ i ]);
  pointLight.color *= distribution(geometryPosition-pointLight.position, tubeDirections[ i ]);`,
)
const areaUniforms = (n: number) => `
uniform highp sampler3D lightGrid;
uniform vec3 gridScale;
uniform vec3 tubeAxes[${n}];
uniform vec4 tubeDirections[${n}];
vec3 closestEmitter(vec3 center, vec3 p, vec3 axis){
  return center+axis*clamp(dot(p-center,axis)/max(dot(axis,axis),.001),-1.,1.);
}
float distribution(vec3 offset,vec4 direction){
  float forward=dot(normalize(offset+vec3(.00001)),direction.xyz);
  float cone=smoothstep(-.37,.52,forward);
  float dist2=dot(offset,offset);
  return (.06+cone*mix(1.,max(.0,forward)*1.25,direction.w))*dist2/(.16+dist2);
}
`
function inject(shader: Shader) {
  shader.uniforms.lightGrid = { value: irradiance }
  shader.uniforms.gridScale = { value: volumeScale }
  shader.uniforms.tubeAxes = { value: tubeAxes }
  shader.uniforms.tubeDirections = { value: directions }
  shader.fragmentShader =
    areaUniforms(lightBudget.count) +
    shader.fragmentShader.replace('#include <lights_fragment_begin>', areaLights).replace(
      '#include <lights_fragment_maps>',
      `#include <lights_fragment_maps>
      if (!isOrthographic) {
        vec3 cell=(cameraPosition+(-vViewPosition*mat3(viewMatrix))) * gridScale + vec3(.5,.0,.5);
        irradiance += texture(lightGrid,cell).rgb * 4.0;
      }`,
    )
}
export function linkProbes(root: T.Object3D) {
  root.traverse((o) => {
    if (!(o instanceof T.Mesh)) return
    const m = o.material
    if (m instanceof T.MeshStandardMaterial && !m.userData.probes) {
      m.userData.probes = true
      m.onBeforeCompile = (shader) => inject(shader)
      m.needsUpdate = true
    }
  })
}

// Sputtering. Real cathodes lose their emitter over life: the coating boils off the coil, a dark
// band of metal deposits on the glass opposite each electrode, the wire thins and eventually a hot
// spot glows through it. uEnd carries the depth of the dark deposit and the hotspot brightness; a
// slow per-lamp wobble keeps the pattern asymmetric between the two ends, as it is on a real tube.
// One material per lamp. The discharge is drawn along the glass in the shader:
// uArc = phosphor output, lit fraction (grows from both electrodes), striation depth, time.
// uEnd = cathode glow at either end, end blackening from sputtered emitter, hotspot from a worn
// cathode whose emitter has been blasted off the coil, phosphor afterglow (0..1).
//
// Afterglow is fed only by a running arc and decays in the simulation. A tube at end of life has
// no arc and therefore no afterglow, which is why it goes dark instead of keeping a ghost.
export function tubeMaterial(base: T.MeshStandardMaterial) {
  const material = base.clone()
  material.userData = { temporary: true, probes: true }
  const arc = { value: new T.Vector4() },
    end = { value: new T.Vector4() },
    glow = { value: new T.Vector2() },
    /*
     * The phosphor's own channel balance, as a modulation around neutral.
     *
     * A fluorescent tube is not a smooth emitter: a triphosphor one is three narrow bands at 450,
     * 543 and 611 nm, and a halophosphate one is two broad bands with a real gap in the deep red.
     * That gap is why reds go brown under an old cool-white T12, and it is the single most
     * recognisable thing about the light. A flat colour cannot carry it, so it arrives here as a
     * per-channel gain on the arc and on the light it casts.
     */
    spectrum = { value: new T.Vector3(1, 1, 1) }
  material.onBeforeCompile = (shader) => {
    inject(shader)
    shader.uniforms.uArc = arc
    shader.uniforms.uEnd = end
    shader.uniforms.uGlow = glow
    shader.uniforms.uSpectrum = spectrum
    shader.vertexShader =
      'varying float vAlong;\n' +
      shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n\tvAlong = uv.y;')
    shader.fragmentShader =
      'uniform vec4 uArc;\nuniform vec4 uEnd;\nuniform vec2 uGlow;\nuniform vec3 uSpectrum;\nvarying float vAlong;\n' +
      shader.fragmentShader
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
          float nearEnd = min(vAlong, 1. - vAlong);
          // Sputtered material sits in a band around each electrode, densest at the coil and
          // fading into the clean glass. The two ends age at different rates.
          float ringA = 1. - smoothstep(.0, .10 + .05 * uEnd.z, vAlong);
          float ringB = 1. - smoothstep(.0, .10 + .05 * uEnd.z, 1. - vAlong);
          float soot = ringA * (.55 + .45 * sin(vAlong * 61.)) + ringB * (.55 + .45 * sin(vAlong * 47. + 2.1));
          // Where the phosphor has been knocked off, the glass reads grey-brown, not white.
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.33, .30, .27), clamp(uEnd.z * 1.2 * soot, 0., .82));
          diffuseColor.rgb *= 1. - .42 * uEnd.z * smoothstep(.16, .0, nearEnd);`,
        )
        .replace(
          '#include <emissivemap_fragment>',
          `#include <emissivemap_fragment>
          {
            float lit = smoothstep(0., .07, uArc.y * .58 - nearEnd);
            /*
             * Striations are a standing pattern, not a travelling one.
             *
             * These used to be sines phase-shifted by uArc.w, the frame clock, so the bands marched
             * down the tube forever. A real striation is a fixed glow structure pinned where the
             * gas sits between two nodes; it brightens and dims with the arc, it does not slide. The
             * scroll was the single most obviously synthetic thing on screen, and it is gone: the
             * pattern is now a function of position along the tube only.
             */
            float waves = sin(vAlong * 46.) * sin(vAlong * 17.);
            float bands = 1. + uArc.z * (waves * .55 + .25 * sin(vAlong * 150.));
            float shade = (1. - uEnd.z * smoothstep(.13, .0, nearEnd)) * (.7 + .3 * smoothstep(.0, .03, nearEnd));
            // Emitter lost from the coil shows as a colder, bluer patch at the very end of the arc.
            float worn = smoothstep(.55, 1., uEnd.z);
            vec3 arcColor = mix(vec3(1.), vec3(.82, .9, 1.0), worn * .7);
            // Afterglow is the phosphor's own light, so it carries the full length, not only the
            // part the arc has reached, and it is cold and dim compared with a live arc.
            float ghost = uEnd.w;
            vec3 cathode = vec3(1., .31, .09) * (smoothstep(.075, .0, vAlong) * uEnd.x + smoothstep(.925, 1., vAlong) * uEnd.y);
            // Glow mode at a spent cathode. The discharge sits on the coil itself, not in the tube:
            // a small orange bead around the electrode with a violet haze in the gas behind it.
            // This is the only thing left to see when a lamp can no longer strike, and it has to
            // stay *small*: a broad wash down the tube is what makes a worn lamp look lit.
            float glowA = smoothstep(.05, .0, vAlong) * uGlow.x;
            float glowB = smoothstep(.95, 1., vAlong) * uGlow.y;
            vec3 glowMode = vec3(1., .42, .16) * (glowA + glowB)
                          + vec3(.55, .30, .80) * (smoothstep(.11, .0, vAlong) * uGlow.x
                                                  + smoothstep(.89, 1., vAlong) * uGlow.y) * .28;
            /*
             * A hot spot burns through the thinned coil near the end once the emitter is mostly
             * gone. It is fixed to the coil — the same point on the filament, held at the same
             * temperature — so it does not wander. It used to oscillate on the clock and read as a
             * blinking dot rather than a burn.
             */
            float spot = smoothstep(.035, .0, abs(vAlong - .021)) * smoothstep(.78, 1., uEnd.z)
                       + smoothstep(.035, .0, abs(1. - vAlong - .024)) * smoothstep(.85, 1., uEnd.z);
            vec3 glow = totalEmissiveRadiance * ghost * .22 * vec3(.86, .92, 1.);
            // The phosphor's channel balance rides on the arc, which is what gives a fluorescent
            // tube its colour character rather than the flat wash of a tinted white.
            totalEmissiveRadiance = totalEmissiveRadiance * uSpectrum * uArc.x * lit * max(bands, 0.) * shade * arcColor
                                    + cathode * 1.7 + vec3(1., .62, .34) * spot * 2.2 + glowMode + glow;
          }`,
        )
  }
  return { material, arc, end, glow, spectrum }
}
