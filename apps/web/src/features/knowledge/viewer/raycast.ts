// Pure 3D raycasting helpers for tap-to-place spatial pins on .glb meshes and .spz/.ply Gaussian Splats.
import type { Model } from './glb.ts'
import type { SplatCloud } from './splat.ts'

export type Vec3 = [number, number, number]

const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
]
const norm = (a: Vec3): Vec3 => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1
  return [a[0] / l, a[1] / l, a[2] / l]
}

/** Builds a world-space ray from normalized device coordinates (-1..1) matching lookAt(eye, center, [0,1,0]) + perspective(fovY, aspect). */
export function unprojectRay(
  ndcX: number,
  ndcY: number,
  eye: Vec3,
  center: Vec3,
  fovY: number,
  aspect: number,
): { origin: Vec3; dir: Vec3 } {
  const forward = norm(sub(center, eye))
  const right = norm(cross(forward, [0, 1, 0]))
  const up = cross(right, forward)
  const tanHalf = Math.tan(fovY / 2)
  const rx = ndcX * aspect * tanHalf
  const ry = ndcY * tanHalf
  const dir = norm([
    forward[0] + right[0] * rx + up[0] * ry,
    forward[1] + right[1] * rx + up[1] * ry,
    forward[2] + right[2] * rx + up[2] * ry,
  ])
  return { origin: [eye[0], eye[1], eye[2]], dir }
}

/** Möller-Trumbore ray-triangle intersection across all meshes of a parsed GLB model. */
export function intersectMesh(origin: Vec3, dir: Vec3, model: Model): Vec3 | null {
  let bestT = Infinity
  const eps = 1e-7
  for (const mesh of model.meshes) {
    const pos = mesh.positions
    const idx = mesh.indices
    const triCount = idx ? Math.floor(idx.length / 3) : Math.floor(pos.length / 9)
    for (let t = 0; t < triCount; t++) {
      const i0 = (idx ? idx[t * 3] : t * 3) * 3
      const i1 = (idx ? idx[t * 3 + 1] : t * 3 + 1) * 3
      const i2 = (idx ? idx[t * 3 + 2] : t * 3 + 2) * 3
      const v0x = pos[i0], v0y = pos[i0 + 1], v0z = pos[i0 + 2]
      const e1x = pos[i1] - v0x, e1y = pos[i1 + 1] - v0y, e1z = pos[i1 + 2] - v0z
      const e2x = pos[i2] - v0x, e2y = pos[i2 + 1] - v0y, e2z = pos[i2 + 2] - v0z
      const px = dir[1] * e2z - dir[2] * e2y
      const py = dir[2] * e2x - dir[0] * e2z
      const pz = dir[0] * e2y - dir[1] * e2x
      const det = e1x * px + e1y * py + e1z * pz
      if (Math.abs(det) < eps) continue
      const invDet = 1 / det
      const sx = origin[0] - v0x, sy = origin[1] - v0y, sz = origin[2] - v0z
      const u = (sx * px + sy * py + sz * pz) * invDet
      if (u < 0 || u > 1) continue
      const qx = sy * e1z - sz * e1y
      const qy = sz * e1x - sx * e1z
      const qz = sx * e1y - sy * e1x
      const v = (dir[0] * qx + dir[1] * qy + dir[2] * qz) * invDet
      if (v < 0 || u + v > 1) continue
      const hitT = (e2x * qx + e2y * qy + e2z * qz) * invDet
      if (hitT > 1e-4 && hitT < bestT) bestT = hitT
    }
  }
  if (!Number.isFinite(bestT)) return null
  return [origin[0] + dir[0] * bestT, origin[1] + dir[1] * bestT, origin[2] + dir[2] * bestT]
}

/** Picks the nearest front-facing Gaussian Splat point inside a tight view ray cone. */
export function intersectSplat(origin: Vec3, dir: Vec3, splat: SplatCloud, maxTan = 0.045): Vec3 | null {
  const pos = splat.positions
  const n = splat.count
  if (!n) return null
  const stride = Math.max(1, Math.floor(n / 40000))
  let bestDepth = Infinity
  let bestIdx = -1
  const maxTan2 = maxTan * maxTan
  for (let i = 0; i < n; i += stride) {
    const k = i * 3
    const vx = pos[k] - origin[0]
    const vy = pos[k + 1] - origin[1]
    const vz = pos[k + 2] - origin[2]
    const along = vx * dir[0] + vy * dir[1] + vz * dir[2]
    if (along <= 1e-4 || along >= bestDepth) continue
    const dx = vx - dir[0] * along
    const dy = vy - dir[1] * along
    const dz = vz - dir[2] * along
    const perp2 = dx * dx + dy * dy + dz * dz
    const r = splat.radii[i] ?? 0.015
    const allow = Math.max(r * r * 2.25, along * along * maxTan2)
    if (perp2 <= allow) {
      bestDepth = along
      bestIdx = k
    }
  }
  if (bestIdx < 0) return null
  return [pos[bestIdx], pos[bestIdx + 1], pos[bestIdx + 2]]
}

/** Ray-sphere fallback when a tap lands near the silhouette of an object. */
export function intersectSphere(origin: Vec3, dir: Vec3, center: Vec3, radius: number): Vec3 | null {
  const oc = sub(origin, center)
  const b = dot(oc, dir)
  const c = dot(oc, oc) - radius * radius
  const disc = b * b - c
  if (disc < 0) return null
  const t = -b - Math.sqrt(disc)
  if (t <= 1e-4) return null
  return [origin[0] + dir[0] * t, origin[1] + dir[1] * t, origin[2] + dir[2] * t]
}

/** Picks a 3D world point from canvas normalized device coordinates on a mesh, splat cloud, or bounding surface. */
export function pick3dPoint(
  ndcX: number,
  ndcY: number,
  eye: Vec3,
  center: Vec3,
  radius: number,
  fovY: number,
  aspect: number,
  model: Model | null,
  splat: SplatCloud | null,
): Vec3 {
  const { origin, dir } = unprojectRay(ndcX, ndcY, eye, center, fovY, aspect)
  if (model) {
    const hit = intersectMesh(origin, dir, model)
    if (hit) return hit
  }
  if (splat) {
    const hit = intersectSplat(origin, dir, splat)
    if (hit) return hit
  }
  const sphereHit = intersectSphere(origin, dir, center, Math.max(1e-4, radius * 0.72))
  if (sphereHit) return sphereHit
  // Final fallback: intersect the camera-facing plane passing through center.
  const planeN = norm(sub(eye, center))
  const denom = dot(dir, planeN)
  if (Math.abs(denom) > 1e-5) {
    const t = dot(sub(center, origin), planeN) / denom
    if (t > 0) return [origin[0] + dir[0] * t, origin[1] + dir[1] * t, origin[2] + dir[2] * t]
  }
  return [center[0], center[1], center[2]]
}
