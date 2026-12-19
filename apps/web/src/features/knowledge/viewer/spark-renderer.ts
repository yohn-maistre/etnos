// Lazy Three.js + @sparkjsdev/spark 2.x Gaussian Splat renderer for Penampil.
// Dynamically imported only when a .rad / .spz / .ply capture opens on a WebGL2 device,
// keeping zero bytes of Three.js or Spark in the first-load web bundle.

export type SparkSplatHandle = {
  render: (
    eye: [number, number, number],
    center: [number, number, number],
    fovRad: number,
    aspect: number,
    near: number,
    far: number,
  ) => void
  projectPoint: (
    x: number,
    y: number,
    z: number,
    cssW: number,
    cssH: number,
  ) => { sx: number; sy: number; visible: boolean }
  getBounds: () => { center: [number, number, number]; radius: number; splatCount: number }
  resize: (cssW: number, cssH: number) => void
  dispose: () => void
}

export type MountSparkOptions = {
  canvas: HTMLCanvasElement
  url: string
  format: 'rad' | 'spz' | 'ply'
  bytes?: Uint8Array
  onProgress?: (fraction: number) => void
  onDirty?: () => void
}

export async function mountSparkSplat(options: MountSparkOptions): Promise<SparkSplatHandle> {
  const [THREE, sparkMod] = await Promise.all([
    import('three'),
    import('@sparkjsdev/spark'),
  ])
  const { SparkRenderer, SplatMesh, SplatFileType } = sparkMod

  const gl = options.canvas.getContext('webgl2', { antialias: false, alpha: true, powerPreference: 'high-performance' })
  if (!gl) throw new Error('nogl2')

  const renderer = new THREE.WebGLRenderer({
    canvas: options.canvas,
    context: gl,
    antialias: false,
    alpha: true,
    preserveDrawingBuffer: false,
  })
  const dpr = Math.min(typeof devicePixelRatio === 'number' ? devicePixelRatio : 1, 1.5)
  renderer.setPixelRatio(dpr)
  renderer.setClearColor(0x000000, 0)

  const rect = options.canvas.getBoundingClientRect()
  const initW = Math.max(1, Math.round(rect.width))
  const initH = Math.max(1, Math.round(rect.height))
  renderer.setSize(initW, initH, false)

  const scene = new THREE.Scene()
  const camera = new THREE.PerspectiveCamera((0.7 * 180) / Math.PI, initW / initH, 0.05, 200)
  const spark = new SparkRenderer({
    renderer,
    onDirty: options.onDirty,
  })
  scene.add(spark)

  const fileType =
    options.format === 'rad'
      ? SplatFileType.RAD
      : options.format === 'spz'
        ? SplatFileType.SPZ
        : SplatFileType.PLY

  const mesh = new SplatMesh(
    options.format === 'rad' || !options.bytes
      ? {
          url: options.url,
          fileType,
          withCredentials: true,
          paged: options.format === 'rad',
          onProgress: (ev) => {
            if (options.onProgress && ev.lengthComputable && ev.total > 0) {
              options.onProgress(Math.min(1, ev.loaded / ev.total))
            }
          },
        }
      : {
          fileBytes: options.bytes,
          fileType,
          onProgress: (ev) => {
            if (options.onProgress && ev.lengthComputable && ev.total > 0) {
              options.onProgress(Math.min(1, ev.loaded / ev.total))
            }
          },
        },
  )

  scene.add(mesh)
  try {
    await mesh.initialized
  } catch (err) {
    try { mesh.dispose() } catch { /* ignore cleanup errors */ }
    try { spark.dispose() } catch { /* ignore cleanup errors */ }
    try { renderer.dispose() } catch { /* ignore cleanup errors */ }
    throw err
  }
  options.onProgress?.(1)

  const tmpVec = new THREE.Vector3()
  let disposed = false

  return {
    render(eye, center, fovRad, aspect, near, far) {
      if (disposed) return
      camera.fov = (fovRad * 180) / Math.PI
      camera.aspect = Math.max(0.01, aspect)
      camera.near = Math.max(0.001, near)
      camera.far = Math.max(camera.near + 0.1, far)
      camera.position.set(eye[0], eye[1], eye[2])
      camera.up.set(0, 1, 0)
      camera.lookAt(center[0], center[1], center[2])
      camera.updateProjectionMatrix()
      camera.updateMatrixWorld()
      renderer.render(scene, camera)
    },
    projectPoint(x, y, z, cssW, cssH) {
      tmpVec.set(x, y, z).project(camera)
      const visible =
        tmpVec.z >= -1 &&
        tmpVec.z <= 1 &&
        tmpVec.x >= -1 &&
        tmpVec.x <= 1 &&
        tmpVec.y >= -1 &&
        tmpVec.y <= 1
      return {
        sx: (tmpVec.x * 0.5 + 0.5) * cssW,
        sy: (0.5 - tmpVec.y * 0.5) * cssH,
        visible,
      }
    },
    getBounds() {
      let cx = 0
      let cy = 0
      let cz = 0
      let r = 1
      try {
        const box = mesh.getBoundingBox(true)
        if (!box.isEmpty()) {
          const c = new THREE.Vector3()
          const sz = new THREE.Vector3()
          box.getCenter(c)
          box.getSize(sz)
          cx = c.x
          cy = c.y
          cz = c.z
          r = Math.max(1e-3, Math.hypot(sz.x, sz.y, sz.z) / 2)
        }
      } catch {
        // Keep safe default unit bounds while paged chunks stream in.
      }
      const splatCount = mesh.paged?.numSplats ?? mesh.packedSplats?.numSplats ?? 0
      return { center: [cx, cy, cz], radius: r, splatCount }
    },
    resize(cssW, cssH) {
      if (disposed) return
      const w = Math.max(1, Math.round(cssW))
      const h = Math.max(1, Math.round(cssH))
      renderer.setPixelRatio(Math.min(typeof devicePixelRatio === 'number' ? devicePixelRatio : 1, 1.5))
      renderer.setSize(w, h, false)
    },
    dispose() {
      if (disposed) return
      disposed = true
      try {
        mesh.dispose()
      } catch {
        /* ignore cleanup errors */
      }
      try {
        spark.dispose()
      } catch {
        /* ignore cleanup errors */
      }
      try {
        renderer.dispose()
      } catch {
        /* ignore cleanup errors */
      }
    },
  }
}
