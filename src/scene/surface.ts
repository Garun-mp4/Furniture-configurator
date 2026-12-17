import type { MeshStandardMaterial } from 'three'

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
