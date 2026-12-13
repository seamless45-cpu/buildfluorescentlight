import * as T from 'three'

type Shader = Parameters<T.Material['onBeforeCompile']>[0]

// Shared one-bounce irradiance volume sampled by every lit surface.
export const nx = 34,
  ny = 13,
  nz = 34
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

// One material per lamp. The discharge is drawn along the glass in the shader:
// uArc = phosphor output, lit fraction (grows from both electrodes), striation depth, time.
// uEnd = cathode glow at either end, end blackening from sputtered emitter, unused.
export function tubeMaterial(base: T.MeshStandardMaterial) {
  const material = base.clone()
  material.userData = { temporary: true, probes: true }
  const arc = { value: new T.Vector4() },
    end = { value: new T.Vector4() }
  material.onBeforeCompile = (shader) => {
    inject(shader)
    shader.uniforms.uArc = arc
    shader.uniforms.uEnd = end
    shader.vertexShader =
      'varying float vAlong;\n' +
      shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n\tvAlong = uv.y;')
    shader.fragmentShader =
      'uniform vec4 uArc;\nuniform vec4 uEnd;\nvarying float vAlong;\n' +
      shader.fragmentShader
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
          float nearEnd = min(vAlong, 1. - vAlong);
          diffuseColor.rgb *= 1. - .9 * uEnd.z * smoothstep(.11, .0, nearEnd);`,
        )
        .replace(
          '#include <emissivemap_fragment>',
          `#include <emissivemap_fragment>
          {
            float lit = smoothstep(0., .07, uArc.y * .58 - nearEnd);
            float waves = sin(vAlong * 46. - uArc.w * 5.3) * sin(vAlong * 17. + uArc.w * 2.9);
            float bands = 1. + uArc.z * (waves * .55 + .25 * sin(vAlong * 150. + uArc.w * 21.));
            float shade = (1. - uEnd.z * smoothstep(.13, .0, nearEnd)) * (.7 + .3 * smoothstep(.0, .03, nearEnd));
            vec3 cathode = vec3(1., .31, .09) * (smoothstep(.075, .0, vAlong) * uEnd.x + smoothstep(.925, 1., vAlong) * uEnd.y);
            totalEmissiveRadiance = totalEmissiveRadiance * uArc.x * lit * max(bands, 0.) * shade + cathode * 1.7;
          }`,
        )
  }
  return { material, arc, end }
}
