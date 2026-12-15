// Original Forma sample. All dimensions below are metres, the feet touch Y = 0.
import { Document, NodeIO } from '@gltf-transform/core'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { CylinderGeometry } from 'three'
import { writeFileSync } from 'node:fs'

export async function makeTable() {
  const doc = new Document(),
    bin = doc.createBuffer(),
    scene = doc.createScene('Table')
  doc.getRoot().setDefaultScene(scene)
  const oak = doc
    .createMaterial('TOP · Столешница')
    .setBaseColorFactor([0.6, 0.36, 0.18, 1])
    .setMetallicFactor(0)
    .setRoughnessFactor(0.46)
  const frame = doc
    .createMaterial('BASE · Подстолье')
    .setBaseColorFactor([0.057, 0.069, 0.083, 1])
    .setMetallicFactor(0.55)
    .setRoughnessFactor(0.52)
  const leg = doc
    .createMaterial('FEET · Ножки')
    .setBaseColorFactor([0.34, 0.154, 0.064, 1])
    .setMetallicFactor(0)
    .setRoughnessFactor(0.62)
  function piece(name: string, g: RoundedBoxGeometry | CylinderGeometry, mat: typeof oak) {
    const prim = doc.createPrimitive().setMaterial(mat)
    if (g.index)
      prim.setIndices(
        doc.createAccessor().setType('SCALAR').setArray(Uint16Array.from(g.index.array)).setBuffer(bin),
      )
    for (const attr of ['position', 'normal'])
      prim.setAttribute(
        attr.toUpperCase(),
        doc
          .createAccessor()
          .setBuffer(bin)
          .setType('VEC3')
          .setArray(Float32Array.from(g.getAttribute(attr).array)),
      )
    const node = doc.createNode(name).setMesh(doc.createMesh().addPrimitive(prim))
    scene.addChild(node)
    g.dispose()
    return node
  }
  piece('Tabletop', new RoundedBoxGeometry(1.4, 0.046, 0.8, 3, 0.016), oak).setTranslation([0, 0.727, 0])
  for (const z of [-1, 1]) {
    piece('Rail', new RoundedBoxGeometry(1.184, 0.058, 0.032, 1, 0.005), frame).setTranslation([
      0,
      0.675,
      z * 0.292,
    ])
    piece('Rail', new RoundedBoxGeometry(0.032, 0.058, 0.584, 1, 0.005), frame).setTranslation([
      z * 0.576,
      0.675,
      0,
    ])
    for (const x of [-1, 1]) {
      piece('Leg', new CylinderGeometry(0.044, 0.026, 0.655, 24), leg).setTranslation([
        x * 0.576,
        0.3275,
        z * 0.292,
      ])
      piece('Collar', new CylinderGeometry(0.047, 0.046, 0.09, 24), frame).setTranslation([
        x * 0.576,
        0.657,
        z * 0.292,
      ])
    }
  }
  return new NodeIO().writeBinary(doc)
}
if (process.argv[1]?.replaceAll('\\', '/').endsWith('/table.ts'))
  writeFileSync('public/forma-table.glb', await makeTable())
