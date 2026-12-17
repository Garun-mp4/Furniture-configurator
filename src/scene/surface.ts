import { Vector4, type MeshStandardMaterial } from 'three'

// Keep one shader across quality changes. Approximate the opening by an
// equal-area disk, including foreshortening and a finite near-field falloff.
export class WindowFill {
  center = new Vector4()
  axis = new Vector4()
  attach(m: MeshStandardMaterial) {
    const compile = m.onBeforeCompile
    const key = m.customProgramCacheKey()
    m.customProgramCacheKey = () => 'window-' + key
    m.onBeforeCompile = (shader, renderer) => {
      compile.call(m, shader, renderer)
      shader.uniforms.aperture = { value: this.center }
      shader.uniforms.apertureAxis = { value: this.axis }
      shader.fragmentShader =
        'uniform vec4 aperture, apertureAxis;\n' +
        shader.fragmentShader.replace(
          '#include <lights_fragment_end>',
          `#include <lights_fragment_end>
          if (aperture.w > 0.) {
            vec3 delta = (viewMatrix * vec4(aperture.xyz,1.)).xyz + vViewPosition;
            float d2 = max(dot(delta,delta), 1.);
            vec3 L = delta * inversesqrt(d2);
            vec3 inward = mat3(viewMatrix)*apertureAxis.xyz;
            float projected = max(dot(-L,inward),0.) * apertureAxis.w;
            float fraction = projected / (projected + d2);
            float cosine = dot(normal,L);
            float facing = .5 * (cosine + sqrt(cosine*cosine + .16*fraction));
            vec3 radiance = vec3(.78,.86,1.) * aperture.w * facing;
            reflectedLight.directDiffuse += material.diffuseContribution * radiance * fraction;
            vec3 R = reflect(-normalize(vViewPosition),normal);
            float blur = fraction + roughnessFactor*roughnessFactor;
            float highlight = max(0.,1.-dot(L,R));
            reflectedLight.directSpecular += material.specularColorBlended * radiance *
              fraction / max(.001,blur) * exp(-2.*highlight/max(.001,blur));
          }`,
        )
    }
  }
}

// Keep the colour of the specular lobe, roll off only the bright end. Matte
// panels need a lower knee than polished lacquer. Do not clamp diffuse light.
export function finishSurface(m: MeshStandardMaterial, groundFade = false) {
  m.customProgramCacheKey = () => (groundFade ? 'forma-floor-finish' : 'forma-finish')
  m.onBeforeCompile = (s) => {
    s.fragmentShader = s.fragmentShader.replace(
      '#include <opaque_fragment>',
      `
      float peak = max(totalSpecular.r, max(totalSpecular.g, totalSpecular.b));
      float polish = 1.0 - roughnessFactor;
      float knee = 0.018 + 0.065 * dot(totalDiffuse, vec3(0.213,0.715,0.072))
        + 0.18 * polish * polish * polish * polish;
      float above = max(0.0, peak - knee);
      float compression = above / (above + knee);
      outgoingLight -= totalSpecular * compression * compression * (1.0 - metalnessFactor) * 0.84;
      #include <opaque_fragment>`,
    )
    if (!groundFade) return
    // mvPosition already includes the instance transform in batched rooms.
    s.vertexShader =
      'varying float floorHeight;\n' +
      s.vertexShader.replace(
        '#include <project_vertex>',
        '#include <project_vertex>\n floorHeight = dot(mvPosition.xyz, viewMatrix[1].xyz) + cameraPosition.y;',
      )
    // The catalog's grain map contains fine variation around 0.23. Use it
    // as detail on satin wood, rather than as the absolute roughness.
    s.fragmentShader =
      'varying float floorHeight;\n' +
      s.fragmentShader
        .replace(
          '#include <roughnessmap_fragment>',
          `#include <roughnessmap_fragment>
        #ifdef USE_ROUGHNESSMAP
          roughnessFactor = 0.36 + 0.6 * roughnessFactor;
        #endif`,
        )
        .replace(
          '#include <opaque_fragment>',
          'outgoingLight *= 1.0 - 0.26 * exp(-abs(floorHeight) / 190.0);\n #include <opaque_fragment>',
        )
  }
}
