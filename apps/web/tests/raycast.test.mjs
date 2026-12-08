import test from 'node:test'
import assert from 'node:assert/strict'
import { intersectMesh, intersectSplat, pick3dPoint, unprojectRay } from '../src/features/knowledge/viewer/raycast.ts'

test('unprojectRay aims at center when NDC is (0, 0)', () => {
  const { origin, dir } = unprojectRay(0, 0, [0, 0, 3], [0, 0, 0], 0.7, 1)
  assert.deepEqual(origin, [0, 0, 3])
  assert.ok(Math.abs(dir[0]) < 1e-6)
  assert.ok(Math.abs(dir[1]) < 1e-6)
  assert.ok(Math.abs(dir[2] + 1) < 1e-6)
})

test('intersectMesh picks the front-most triangle hit and ignores misses', () => {
  const model = {
    meshes: [
      {
        // Two overlapping quads along Z: front at z=0.5, back at z=-0.5
        positions: new Float32Array([
          -1, -1, 0.5, 1, -1, 0.5, 0, 1, 0.5,
          -1, -1, -0.5, 1, -1, -0.5, 0, 1, -0.5,
        ]),
        normals: null,
        uvs: null,
        indices: new Uint16Array([0, 1, 2, 3, 4, 5]),
        color: [1, 1, 1, 1],
        texture: null,
        doubleSided: true,
      },
    ],
    min: [-1, -1, -0.5],
    max: [1, 1, 0.5],
    triangles: 2,
  }
  const hit = intersectMesh([0, 0, 3], [0, 0, -1], model)
  assert.ok(hit)
  assert.ok(Math.abs(hit[2] - 0.5) < 1e-5, 'hits front triangle at z=0.5')
  const miss = intersectMesh([5, 5, 3], [0, 0, -1], model)
  assert.equal(miss, null)
})

test('intersectSplat picks the closest front splat point inside the ray cone', () => {
  const splat = {
    count: 3,
    positions: new Float32Array([
      0.01, 0.0, -0.4, // back splat
      0.0, 0.01, 0.6,  // front splat
      4.0, 4.0, 0.0,   // far off-axis
    ]),
    colors: new Float32Array(12),
    radii: new Float32Array([0.05, 0.05, 0.05]),
    min: [-1, -1, -1],
    max: [4, 4, 1],
  }
  const hit = intersectSplat([0, 0, 3], [0, 0, -1], splat)
  assert.ok(hit)
  assert.ok(Math.abs(hit[2] - 0.6) < 1e-5, 'picks nearer splat at z=0.6')
})

test('pick3dPoint falls back cleanly to bounding sphere when tapping off mesh', () => {
  const hit = pick3dPoint(0, 0, [0, 0, 3], [0, 0, 0], 1, 0.7, 1, null, null)
  assert.ok(hit.every((n) => Number.isFinite(n)))
  assert.ok(hit[2] > 0.5 && hit[2] < 1)
})
