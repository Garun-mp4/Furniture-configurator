// Original Forma sample. All dimensions below are metres, the feet touch Y = 0.
import {Document,NodeIO} from '@gltf-transform/core'
import {RoundedBoxGeometry} from 'three/addons/geometries/RoundedBoxGeometry.js'
import {CylinderGeometry} from 'three'
import {writeFileSync} from 'node:fs'

export async function makeTable(){
  const doc=new Document(),bin=doc.createBuffer(),scene=doc.createScene('Table')
  doc.getRoot().setDefaultScene(scene)
  const oak=doc.createMaterial('TOP · Столешница').setBaseColorFactor([0.60,0.36,0.18,1]).setMetallicFactor(0).setRoughnessFactor(.46)
  const frame=doc.createMaterial('BASE · Подстолье').setBaseColorFactor([.057,.069,.083,1]).setMetallicFactor(.55).setRoughnessFactor(.52)
  const leg=doc.createMaterial('FEET · Ножки').setBaseColorFactor([.34,.154,.064,1]).setMetallicFactor(0).setRoughnessFactor(.62)
  function piece(name:string,g:RoundedBoxGeometry|CylinderGeometry,mat:typeof oak){
    const prim=doc.createPrimitive().setMaterial(mat)
    if(g.index)prim.setIndices(doc.createAccessor().setType('SCALAR').setArray(Uint16Array.from(g.index.array)).setBuffer(bin))
    for(const attr of ['position','normal'])prim.setAttribute(attr.toUpperCase(),doc.createAccessor().setBuffer(bin).setType('VEC3').setArray(Float32Array.from(g.getAttribute(attr).array)))
    const node=doc.createNode(name).setMesh(doc.createMesh().addPrimitive(prim))
    scene.addChild(node);g.dispose()
    return node
  }
  piece('Tabletop',new RoundedBoxGeometry(1.4,.046,.8,3,.016),oak).setTranslation([0,.727,0])
  for(const z of [-1,1]){
    piece('Rail',new RoundedBoxGeometry(1.184,.058,.032,1,.005),frame).setTranslation([0,.675,z*.292])
    piece('Rail',new RoundedBoxGeometry(.032,.058,.584,1,.005),frame).setTranslation([z*.576,.675,0])
    for(const x of [-1,1]){
      piece('Leg',new CylinderGeometry(.044,.026,.655,24),leg).setTranslation([x*.576,.3275,z*.292])
      piece('Collar',new CylinderGeometry(.047,.046,.09,24),frame).setTranslation([x*.576,.657,z*.292])
    }
  }
  return new NodeIO().writeBinary(doc)
}
if(process.argv[1]?.replaceAll('\\','/').endsWith('/table.ts'))writeFileSync('public/forma-table.glb',await makeTable())
