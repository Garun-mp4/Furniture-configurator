import * as T from 'three'
import type { Furniture } from './furniture'

// Keep original picking meshes in their own coordinate systems. Only draw
// instances for repeated opaque parts of inactive furniture in large rooms.
export class Batch {
  private groups: T.InstancedMesh[] = []
  private originals: T.Mesh[] = []
  private models: Furniture[] = []
  constructor(private scene: T.Scene) {}
  update(models: Furniture[]) {
    if (models.length === this.models.length && models.every((m, i) => m === this.models[i])) return
    this.clear()
    this.models = models
    const bins = new Map<string, T.Mesh[]>()
    for (const m of models) {
      m.root.updateMatrixWorld(true)
      for (const { mesh, part } of m.pieces) {
        if (!mesh.visible || part.mat === 'glass' || part.mat === 'mirror') continue
        const key = mesh.geometry.uuid + ':' + (mesh.material as T.Material).uuid
        if (!bins.has(key)) bins.set(key, [])
        bins.get(key)!.push(mesh)
      }
    }
    for (const list of bins.values()) {
      if (list.length < 4) continue
      const first = list[0],
        mesh = new T.InstancedMesh(first.geometry, first.material, list.length)
      list.forEach((v, i) => {
        mesh.setMatrixAt(i, v.matrixWorld)
        v.visible = false
        v.userData.batched = true
      })
      mesh.castShadow = first.castShadow
      mesh.receiveShadow = true
      this.scene.add(mesh)
      this.groups.push(mesh)
      this.originals.push(...list)
    }
  }
  clear() {
    this.models = []
    for (const m of this.groups) {
      m.removeFromParent()
      m.dispose()
    }
    for (const m of this.originals) {
      m.visible = true
      delete m.userData.batched
    }
    this.originals = []
    this.groups = []
  }
}
