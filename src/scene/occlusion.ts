import * as T from 'three'
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js'
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js'

// Keep the original multisampled color buffer. Only the AO and denoise passes
// need intermediate buffers, at half resolution.
export function occlusion(gl: T.WebGLRenderer, scene: T.Scene) {
  let pass: GTAOPass | undefined, quad: FullScreenQuad | undefined
  function render(camera: T.PerspectiveCamera) {
    const w = Math.ceil(gl.domElement.width / 2),
      h = Math.ceil(gl.domElement.height / 2)
    if (!pass) {
      pass = new GTAOPass(scene, camera, w, h)
      pass.output = GTAOPass.OUTPUT.Off
      pass.updateGtaoMaterial({
        radius: 240,
        thickness: 95,
        samples: 12,
        distanceFallOff: 0.85,
        scale: 1.35,
      })
      pass.updatePdMaterial({ radius: 4, samples: 8, depthPhi: 45 })
      quad = new FullScreenQuad(pass.blendMaterial)
    }
    if (w !== pass.width || h !== pass.height) pass.setSize(w, h)
    pass.camera = camera
    const hidden: T.Object3D[] = []
    scene.traverseVisible((o) => {
      if (
        o instanceof T.Mesh &&
        (o.userData.shadowOnly || o.material.transparent || 'isReflector' in o)
      ) {
        hidden.push(o)
        o.visible = false
      }
    })
    const auto = gl.autoClear
    try {
      pass.render(gl, pass.gtaoRenderTarget, pass.pdRenderTarget, 0, false)
      pass.blendMaterial.uniforms.intensity.value = 0.56
      pass.blendMaterial.uniforms.tDiffuse.value = pass.pdRenderTarget.texture
      gl.setRenderTarget(null)
      gl.autoClear = false
      quad!.render(gl)
    } finally {
      scene.overrideMaterial = null
      hidden.forEach((o) => (o.visible = true))
      gl.autoClear = auto
      gl.setRenderTarget(null)
    }
  }
  return {
    render,
    dispose() {
      pass?.dispose()
      pass?.gtaoMaterial.dispose()
      pass?.blendMaterial.dispose()
      quad?.dispose()
    },
  }
}
