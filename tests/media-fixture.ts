import { readFileSync, mkdtempSync, unlinkSync, rmdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { execFileSync } from 'node:child_process'
import { path as ffmpeg } from '@seankit/ffmpeg'
import sharp from 'sharp'
import { processAsset } from '../server/assetWorker'
import type { Platform } from './platform-fixture'
import type { Shop } from './requests'
import { identity } from '../src/platform/calibration'
import { starter } from '../src/platform/schema'

export const table = readFileSync('public/forma-table.glb')
export function testMovie() {
  const folder = mkdtempSync(resolve('artifacts', 'video-')),
    file = join(folder, 'clip.mp4')
  try {
    execFileSync(
      ffmpeg!,
      [
        '-hide_banner',
        '-v',
        'error',
        '-f',
        'lavfi',
        '-i',
        'color=c=0xE2C6A5:s=640x360:r=25:d=1',
        '-f',
        'lavfi',
        '-i',
        'color=c=0x805337:s=640x360:r=25:d=1',
        '-filter_complex',
        '[0:v][1:v]concat=n=2:v=1:a=0',
        '-threads',
        '2',
        '-pix_fmt',
        'yuv420p',
        '-c:v',
        'libx264',
        file,
      ],
      { windowsHide: true },
    )
    return readFileSync(file)
  } finally {
    try {
      unlinkSync(file)
    } finally {
      rmdirSync(folder)
    }
  }
}
export const testPhoto = () =>
  sharp({ create: { width: 720, height: 405, channels: 3, background: '#eed1be' } })
    .jpeg()
    .withExif({ IFD0: { Copyright: 'Internal note' } })
    .toBuffer()
export const upload = (
  a: Shop,
  name: string,
  data: Buffer,
  status = 200,
  extra: Record<string, string> = {},
) =>
  a.call(a.path + '/assets', data, status, {
    'content-type': 'application/octet-stream',
    'x-file': encodeURIComponent(name),
    'x-rights': 'yes',
    ...extra,
  })
export const asset = (a: Shop, id: string) =>
  a.call(a.path + '/assets').then((rows) => rows.find((x: { id: string }) => x.id === id))
export const calibrate = (
  a: Shop,
  id: string,
  calibration = identity,
  expected = [1400, 750, 800],
  status = 200,
) => a.call(a.path + '/assets/' + id, { action: 'confirm', accept: true, calibration, expected }, status)
export async function makeModel(f: Platform, a: Shop, previous?: string) {
  const { id } = await upload(a, 'Стол.glb', table, 200, previous ? { 'x-previous': previous } : {})
  await processAsset(f.db)
  await calibrate(a, id)
  await processAsset(f.db)
  return id as string
}
export function readyProduct(id: string) {
  const product = starter('glb')
  product.asset = id
  product.name = 'Обеденный стол'
  product.sku = 'TAB-1'
  product.status = 'available'
  product.price = 25500
  product.extras = { walnut: 1550 }
  product.slots = [{ index: 0, name: 'Столешница', finishes: ['oak', 'walnut'] }]
  return product
}
export async function publishDraft(a: Shop, revision: number) {
  await a.call(a.path + '/draft', { draft: a.draft, revision }, 200, {}, 'PUT')
  await a.call(a.path + '/site', { action: 'publish', revision: revision + 1 })
}

export async function makeLimitModel() {
  const { BoxGeometry } = await import('three')
  const { Document, NodeIO } = await import('@gltf-transform/core')
  const doc = new Document(),
    bin = doc.createBuffer(),
    scene = doc.createScene()
  doc.getRoot().setDefaultScene(scene)
  const geometry = new BoxGeometry(1.4, 0.75, 0.8, 100, 100, 100)
  const pixels = await sharp({
    create: { width: 2048, height: 2048, channels: 3, background: '#e7b997' },
  })
    .composite([
      {
        input: Buffer.from(
          '<svg xmlns="http://www.w3.org/2000/svg" width="2048" height="2048"><path stroke="#624233" stroke-width="24" d="M0 64 H2048 M0 1984 H2048"/></svg>',
        ),
      },
    ])
    .png()
    .toBuffer()
  const texture = doc.createTexture().setMimeType('image/png').setImage(pixels)
  const mat = doc
    .createMaterial('Surface')
    .setBaseColorTexture(texture)
    .setMetallicFactor(0)
    .setRoughnessFactor(0.62)
  const primitive = doc.createPrimitive().setMaterial(mat)
  for (const [name, semantic] of [
    ['position', 'POSITION'],
    ['uv', 'TEXCOORD_0'],
    ['normal', 'NORMAL'],
  ]) {
    primitive.setAttribute(
      semantic,
      doc
        .createAccessor()
        .setBuffer(bin)
        .setType(name === 'uv' ? 'VEC2' : 'VEC3')
        .setArray(Float32Array.from(geometry.getAttribute(name).array)),
    )
  }
  primitive.setIndices(
    doc
      .createAccessor()
      .setBuffer(bin)
      .setType('SCALAR')
      .setArray(Uint16Array.from(geometry.index!.array)),
  )
  scene.addChild(doc.createNode().setMesh(doc.createMesh().addPrimitive(primitive)))
  return Buffer.from(await new NodeIO().writeBinary(doc))
}
