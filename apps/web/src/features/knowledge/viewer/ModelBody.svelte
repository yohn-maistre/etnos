<script lang="ts">
  import { m } from '../../../paraglide/messages.js'
  import { intlLocale } from '../../../lib/i18n.ts'
  // 3D object & Gaussian Splat viewer (Penampil): renders .glb meshes and .spz / .ply 3D Gaussian Splats
  // in plain WebGL (zero heavy 3D engine), plus clickable 3D spatial pins linked to Kamus words and notes.
  import { onMount } from 'svelte'
  import { MapPin, Minus, Plus, RotateCcw, Trash2, X } from '@lucide/svelte'
  import { parseGlb, type Model } from './glb.ts'
  import { parsePly, parseSpz, type SplatCloud } from './splat.ts'
  import type { SparkSplatHandle } from './spark-renderer.ts'
  import { pick3dPoint, type Vec3 } from './raycast.ts'
  import { sizeLabel, type ViewerObject } from './viewer-data.ts'
  import { request } from '../../../lib/api'

  type SpatialPin = {
    id: string
    targetId: string
    x: number
    y: number
    z: number
    label: string
    note: string
    kamusWord: string
    voiceClipId: string | null
    authorName: string
    created: number
    canDelete: boolean
  }

  let { object }: { object: ViewerObject } = $props()
  const spec = $derived(object.model!)

  let canvas = $state<HTMLCanvasElement>(),
    phase = $state<'loading' | 'ready' | 'failed' | 'nogl'>('loading'),
    progress = $state(0),
    light = $state<'kamera' | 'atas'>('kamera'),
    model = $state<Model | null>(null),
    splat = $state<SplatCloud | null>(null),
    sparkCount = $state(0),
    pins = $state<SpatialPin[]>([]),
    projected = $state<(SpatialPin & { sx: number; sy: number; visible: boolean })[]>([]),
    activePin = $state<SpatialPin | null>(null),
    addingPin = $state(false),
    draftPoint = $state<Vec3 | null>(null),
    draftProjected = $state<{ sx: number; sy: number; visible: boolean } | null>(null),
    draftLabel = $state(''),
    draftWord = $state(''),
    draftNote = $state(''),
    pinBusy = $state(false),
    deleteBusy = $state(false),
    pinMsg = $state('')

  let gl: WebGLRenderingContext | WebGL2RenderingContext | null = null
  let sparkHandle: SparkSplatHandle | null = null
  let mounted = true
  let meshProg: WebGLProgram | null = null
  let splatProg: WebGLProgram | null = null
  let splatBuffers: { pos: WebGLBuffer; col: WebGLBuffer; rad: WebGLBuffer; count: number } | null = null
  let draws: { vbo: WebGLBuffer[]; ibo: WebGLBuffer | null; count: number; type: number; tex: WebGLTexture | null; color: number[]; hasUv: boolean; hasN: boolean; double: boolean }[] = []
  let yaw = 0.6, pitch = 0.25, dist = 2.6, raf = 0, drag: [number, number] | null = null, tapStart: [number, number] | null = null
  let center: Vec3 = [0, 0, 0], radius = 1
  const pointers = new Map<number, [number, number]>()
  let pinch = 0

  const MESH_VS = `attribute vec3 p; attribute vec3 n; attribute vec2 t; uniform mat4 vp; varying vec3 vn; varying vec2 vt; varying vec3 vw;
    void main() { vn = n; vt = t; vw = p; gl_Position = vp * vec4(p, 1.0); }`
  const MESH_FS = `precision mediump float; varying vec3 vn; varying vec2 vt; varying vec3 vw; uniform sampler2D tex; uniform vec4 color; uniform float useTex; uniform float useN;
    uniform vec3 light; uniform vec3 eye;
    void main() {
      vec4 base = color * mix(vec4(1.0), texture2D(tex, vt), useTex);
      vec3 N = normalize(mix(vec3(0.0, 1.0, 0.0), vn, useN));
      vec3 V = normalize(eye - vw);
      if (dot(N, V) < 0.0) N = -N;
      float diff = max(dot(N, normalize(light)), 0.0);
      float rim = pow(1.0 - max(dot(N, V), 0.0), 3.0) * 0.12;
      vec3 c = base.rgb * (0.38 + 0.72 * diff) + rim;
      gl_FragColor = vec4(c, base.a);
    }`

  const SPLAT_VS = `attribute vec3 p; attribute vec4 c; attribute float r; uniform mat4 vp; uniform float focal; varying vec4 vc;
    void main() {
      vc = c;
      vec4 clip = vp * vec4(p, 1.0);
      gl_Position = clip;
      float depth = max(0.05, clip.w);
      gl_PointSize = clamp((r * focal) / depth, 2.0, 42.0);
    }`
  const SPLAT_FS = `precision mediump float; varying vec4 vc;
    void main() {
      vec2 d = gl_PointCoord * 2.0 - 1.0;
      float r2 = dot(d, d);
      if (r2 > 1.0) discard;
      float g = exp(-3.6 * r2) * vc.a;
      if (g < 0.02) discard;
      gl_FragColor = vec4(vc.rgb * g, g);
    }`

  function currentEye(): Vec3 {
    return [
      center[0] + Math.cos(pitch) * Math.sin(yaw) * radius * dist,
      center[1] + Math.sin(pitch) * radius * dist,
      center[2] + Math.cos(pitch) * Math.cos(yaw) * radius * dist,
    ]
  }

  async function loadPins() {
    try {
      const res = await request<{ pins: SpatialPin[] }>('/v1/viewer/' + encodeURIComponent(object.id) + '/pins', undefined, undefined, true)
      pins = res.pins ?? []
      wake()
    } catch {
      pins = []
    }
  }

  async function submitPin() {
    if (!draftLabel.trim() || pinBusy) return
    pinBusy = true; pinMsg = ''
    try {
      // Use the raycasted tap point when picked, otherwise place along the current view ray.
      const [x, y, z] = draftPoint ?? [
        center[0] + Math.cos(pitch) * Math.sin(yaw) * radius * 0.65,
        center[1] + Math.sin(pitch) * radius * 0.65,
        center[2] + Math.cos(pitch) * Math.cos(yaw) * radius * 0.65,
      ]
      const created = await request<SpatialPin>('/v1/viewer/' + encodeURIComponent(object.id) + '/pins', {
        x, y, z,
        label: draftLabel.trim(),
        kamusWord: draftWord.trim(),
        note: draftNote.trim(),
      })
      pins = [...pins, created]
      activePin = created
      addingPin = false
      draftPoint = null
      draftProjected = null
      draftLabel = ''; draftWord = ''; draftNote = ''
      wake()
    } catch (e) {
      pinMsg = e instanceof Error ? e.message : m.vw_pin_sign_in()
    } finally {
      pinBusy = false
    }
  }

  async function deletePin(pin: SpatialPin) {
    if (deleteBusy) return
    deleteBusy = true; pinMsg = ''
    try {
      await request('/v1/viewer/pins/' + encodeURIComponent(pin.id) + '/delete', {})
      pins = pins.filter((p) => p.id !== pin.id)
      if (activePin?.id === pin.id) activePin = null
      wake()
    } catch (e) {
      pinMsg = e instanceof Error ? e.message : m.vw_pin_delete_failed()
    } finally {
      deleteBusy = false
    }
  }

  function detectFormat(bytes: Uint8Array, headerFmt: string | null): 'glb' | 'spz' | 'rad' | 'ply' {
    if (headerFmt === 'rad' || headerFmt === 'spz' || headerFmt === 'ply' || headerFmt === 'glb') return headerFmt
    if (spec.format === 'rad' || spec.format === 'spz' || spec.format === 'ply' || spec.format === 'glb') return spec.format
    if (bytes.length >= 4 && bytes[0] === 0x67 && bytes[1] === 0x6c && bytes[2] === 0x54 && bytes[3] === 0x46) return 'glb'
    if (bytes.length >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b) return 'spz'
    if (bytes.length >= 4 && bytes[0] === 0x52 && bytes[1] === 0x41 && bytes[2] === 0x44 && bytes[3] === 0x30) return 'rad'
    if (bytes.length >= 4 && bytes[0] === 0x70 && bytes[1] === 0x6c && bytes[2] === 0x79) return 'ply'
    const lower = spec.src.toLowerCase()
    if (lower.endsWith('.rad')) return 'rad'
    if (lower.endsWith('.spz')) return 'spz'
    if (lower.endsWith('.ply')) return 'ply'
    return 'glb'
  }

  function disposeSpark() {
    if (sparkHandle) {
      sparkHandle.dispose()
      sparkHandle = null
    }
  }

  async function trySpark(format: 'rad' | 'spz' | 'ply', bytes?: Uint8Array): Promise<boolean> {
    if (!canvas) return false
    try {
      const hasWebGl2 = typeof WebGL2RenderingContext !== 'undefined'
      if (!hasWebGl2) return false
      const { mountSparkSplat } = await import('./spark-renderer.ts')
      const handle = await mountSparkSplat({
        canvas,
        url: spec.src,
        format,
        bytes,
        onProgress: (fraction) => { progress = fraction },
        onDirty: () => wake(),
      })
      if (!mounted) {
        handle.dispose()
        return true
      }
      sparkHandle = handle
      const b = handle.getBounds()
      center = b.center
      radius = b.radius
      sparkCount = b.splatCount
      return true
    } catch {
      return false
    }
  }

  async function load() {
    phase = 'loading'; progress = 0; model = null; splat = null; sparkCount = 0; splatBuffers = null; draws = []
    disposeSpark()
    try {
      // Stream chunked .rad directly through Spark 2.x paged HTTP Range requests without pre-downloading.
      if (spec.format === 'rad' || spec.src.toLowerCase().endsWith('.rad')) {
        const ok = await trySpark('rad')
        if (!mounted) return
        if (!ok) throw new Error('nogl')
        phase = 'ready'
        wake()
        return
      }
      const res = await fetch(spec.src)
      if (!res.ok || !res.body) throw new Error(String(res.status))
      const total = Number(res.headers.get('content-length')) || spec.bytes || 1, reader = res.body.getReader(), parts: Uint8Array[] = []
      let got = 0
      for (;;) { const { done, value } = await reader.read(); if (done) break; parts.push(value); got += value.length; progress = Math.min(1, got / total) }
      const buf = new Uint8Array(got); let o = 0
      for (const p of parts) { buf.set(p, o); o += p.length }
      const fmt = detectFormat(buf, res.headers.get('x-etnos-3d-format'))
      if (fmt === 'glb') {
        model = parseGlb(buf.buffer)
        await uploadMesh(model)
      } else if (fmt === 'rad') {
        const ok = await trySpark('rad')
        if (!mounted) return
        if (!ok) throw new Error('nogl')
      } else {
        const ok = await trySpark(fmt, buf)
        if (!mounted) return
        if (!ok) {
          splat = fmt === 'spz' ? await parseSpz(buf.buffer) : parsePly(buf.buffer)
          uploadSplat(splat)
        }
      }
      phase = 'ready'
      wake()
    } catch (e) {
      phase = e instanceof Error && e.message === 'nogl' ? 'nogl' : 'failed'
    }
  }

  function ensureGl() {
    if (!canvas) throw new Error('nogl')
    if (!gl) gl = canvas.getContext('webgl2', { antialias: true, alpha: true }) ?? canvas.getContext('webgl', { antialias: true, alpha: true })
    if (!gl) throw new Error('nogl')
    return gl
  }

  function compileProgram(g: WebGLRenderingContext | WebGL2RenderingContext, vs: string, fs: string) {
    const sh = (type: number, src: string) => { const s = g.createShader(type)!; g.shaderSource(s, src); g.compileShader(s); return s }
    const prog = g.createProgram()!
    g.attachShader(prog, sh(g.VERTEX_SHADER, vs)); g.attachShader(prog, sh(g.FRAGMENT_SHADER, fs)); g.linkProgram(prog)
    return prog
  }

  function uploadSplat(cloud: SplatCloud) {
    const g = ensureGl()
    splatProg = compileProgram(g, SPLAT_VS, SPLAT_FS)
    const mkBuf = (data: Float32Array) => { const b = g.createBuffer()!; g.bindBuffer(g.ARRAY_BUFFER, b); g.bufferData(g.ARRAY_BUFFER, data, g.STATIC_DRAW); return b }
    splatBuffers = { pos: mkBuf(cloud.positions), col: mkBuf(cloud.colors), rad: mkBuf(cloud.radii), count: cloud.count }
    center = [(cloud.min[0] + cloud.max[0]) / 2, (cloud.min[1] + cloud.max[1]) / 2, (cloud.min[2] + cloud.max[2]) / 2]
    radius = Math.max(1e-6, Math.hypot(cloud.max[0] - cloud.min[0], cloud.max[1] - cloud.min[1], cloud.max[2] - cloud.min[2]) / 2)
  }

  async function uploadMesh(m: Model) {
    const g = ensureGl()
    meshProg = compileProgram(g, MESH_VS, MESH_FS)
    const big = g instanceof WebGL2RenderingContext || !!g.getExtension('OES_element_index_uint')
    draws = []
    for (const mesh of m.meshes) {
      const buf = (data: ArrayBufferView, target: number = g.ARRAY_BUFFER) => { const b = g.createBuffer()!; g.bindBuffer(target, b); g.bufferData(target, data, g.STATIC_DRAW); return b }
      const vbo = [buf(mesh.positions), buf(mesh.normals ?? new Float32Array(mesh.positions.length)), buf(mesh.uvs ?? new Float32Array((mesh.positions.length / 3) * 2))]
      let ibo: WebGLBuffer | null = null, count = mesh.positions.length / 3, type: number = g.UNSIGNED_SHORT
      if (mesh.indices) {
        if (mesh.indices instanceof Uint32Array && !big) continue
        ibo = buf(mesh.indices, g.ELEMENT_ARRAY_BUFFER); count = mesh.indices.length; type = mesh.indices instanceof Uint32Array ? g.UNSIGNED_INT : g.UNSIGNED_SHORT
      }
      let tex: WebGLTexture | null = null
      if (mesh.texture) {
        const bitmap = await createImageBitmap(mesh.texture, { imageOrientation: 'none' } as ImageBitmapOptions)
        tex = g.createTexture()
        g.bindTexture(g.TEXTURE_2D, tex)
        g.pixelStorei(g.UNPACK_FLIP_Y_WEBGL, false)
        g.texImage2D(g.TEXTURE_2D, 0, g.RGBA, g.RGBA, g.UNSIGNED_BYTE, bitmap)
        const pow2 = (v: number) => (v & (v - 1)) === 0
        if (g instanceof WebGL2RenderingContext || (pow2(bitmap.width) && pow2(bitmap.height))) { g.generateMipmap(g.TEXTURE_2D); g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MIN_FILTER, g.LINEAR_MIPMAP_LINEAR) }
        else { g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MIN_FILTER, g.LINEAR); g.texParameteri(g.TEXTURE_2D, g.TEXTURE_WRAP_S, g.CLAMP_TO_EDGE); g.texParameteri(g.TEXTURE_2D, g.TEXTURE_WRAP_T, g.CLAMP_TO_EDGE) }
        bitmap.close()
      }
      draws.push({ vbo, ibo, count, type, tex, color: mesh.color, hasUv: !!mesh.uvs, hasN: !!mesh.normals, double: mesh.doubleSided })
    }
    center = [(m.min[0] + m.max[0]) / 2, (m.min[1] + m.max[1]) / 2, (m.min[2] + m.max[2]) / 2]
    radius = Math.max(1e-6, Math.hypot(m.max[0] - m.min[0], m.max[1] - m.min[1], m.max[2] - m.min[2]) / 2)
  }

  function projectPoint(vp: Float32Array, x: number, y: number, z: number, cssW: number, cssH: number) {
    const cx = vp[0] * x + vp[4] * y + vp[8] * z + vp[12]
    const cy = vp[1] * x + vp[5] * y + vp[9] * z + vp[13]
    const cz = vp[2] * x + vp[6] * y + vp[10] * z + vp[14]
    const cw = vp[3] * x + vp[7] * y + vp[11] * z + vp[15]
    if (cw <= 0.01) return { sx: -999, sy: -999, visible: false }
    const nx = cx / cw, ny = cy / cw, nz = cz / cw
    const visible = nx >= -1 && nx <= 1 && ny >= -1 && ny <= 1 && nz >= -1 && nz <= 1
    return { sx: (nx * 0.5 + 0.5) * cssW, sy: (0.5 - ny * 0.5) * cssH, visible }
  }

  function projectPin(vp: Float32Array, pin: SpatialPin, cssW: number, cssH: number) {
    return { ...pin, ...projectPoint(vp, pin.x, pin.y, pin.z, cssW, cssH) }
  }

  function wake() { if (!raf) raf = requestAnimationFrame(frame) }
  function frame() {
    raf = 0
    if (!canvas) return
    const rect = canvas.getBoundingClientRect()
    const eye = currentEye()
    if (sparkHandle) {
      const cssW = Math.max(1, rect.width)
      const cssH = Math.max(1, rect.height)
      sparkHandle.resize(cssW, cssH)
      sparkHandle.render(eye, center, 0.7, cssW / cssH, radius * dist * 0.05, radius * dist * 4)
      if (pins.length) {
        projected = pins.map((pin) => ({ ...pin, ...sparkHandle!.projectPoint(pin.x, pin.y, pin.z, cssW, cssH) }))
      } else if (projected.length) {
        projected = []
      }
      if (addingPin && draftPoint) {
        draftProjected = sparkHandle.projectPoint(draftPoint[0], draftPoint[1], draftPoint[2], cssW, cssH)
      } else if (draftProjected) {
        draftProjected = null
      }
      return
    }
    const g = gl
    if (!g) return
    const dpr = Math.min(2, devicePixelRatio || 1)
    const w = Math.max(1, Math.round(rect.width * dpr)), h = Math.max(1, Math.round(rect.height * dpr))
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h }
    g.viewport(0, 0, w, h)
    g.clearColor(0, 0, 0, 0); g.clear(g.COLOR_BUFFER_BIT | g.DEPTH_BUFFER_BIT)
    const vp = mul(perspective(0.7, w / h, radius * dist * 0.05, radius * dist * 4), lookAt(eye, center, [0, 1, 0]))

    if (splatBuffers && splatProg) {
      g.disable(g.DEPTH_TEST)
      g.enable(g.BLEND)
      g.blendFunc(g.ONE, g.ONE_MINUS_SRC_ALPHA)
      g.useProgram(splatProg)
      g.uniformMatrix4fv(g.getUniformLocation(splatProg, 'vp'), false, vp)
      g.uniform1f(g.getUniformLocation(splatProg, 'focal'), h / Math.tan(0.35))
      const ap = g.getAttribLocation(splatProg, 'p'), ac = g.getAttribLocation(splatProg, 'c'), ar = g.getAttribLocation(splatProg, 'r')
      if (ap >= 0) { g.bindBuffer(g.ARRAY_BUFFER, splatBuffers.pos); g.enableVertexAttribArray(ap); g.vertexAttribPointer(ap, 3, g.FLOAT, false, 0, 0) }
      if (ac >= 0) { g.bindBuffer(g.ARRAY_BUFFER, splatBuffers.col); g.enableVertexAttribArray(ac); g.vertexAttribPointer(ac, 4, g.FLOAT, false, 0, 0) }
      if (ar >= 0) { g.bindBuffer(g.ARRAY_BUFFER, splatBuffers.rad); g.enableVertexAttribArray(ar); g.vertexAttribPointer(ar, 1, g.FLOAT, false, 0, 0) }
      g.drawArrays(g.POINTS, 0, splatBuffers.count)
      g.disable(g.BLEND)
    } else if (meshProg) {
      g.enable(g.DEPTH_TEST)
      g.useProgram(meshProg)
      const L = light === 'kamera' ? [eye[0] - center[0] + radius * 0.6, eye[1] - center[1] + radius * 1.2, eye[2] - center[2]] : [0.25, 1, 0.35]
      g.uniformMatrix4fv(g.getUniformLocation(meshProg, 'vp'), false, vp)
      g.uniform3fv(g.getUniformLocation(meshProg, 'light'), L)
      g.uniform3fv(g.getUniformLocation(meshProg, 'eye'), eye)
      const ap = g.getAttribLocation(meshProg, 'p'), an = g.getAttribLocation(meshProg, 'n'), at = g.getAttribLocation(meshProg, 't')
      for (const d of draws) {
        if (d.double) g.disable(g.CULL_FACE); else g.enable(g.CULL_FACE)
        for (const [loc, b, size] of [[ap, d.vbo[0], 3], [an, d.vbo[1], 3], [at, d.vbo[2], 2]] as [number, WebGLBuffer, number][]) {
          if (loc < 0) continue
          g.bindBuffer(g.ARRAY_BUFFER, b); g.enableVertexAttribArray(loc); g.vertexAttribPointer(loc, size, g.FLOAT, false, 0, 0)
        }
        g.uniform4fv(g.getUniformLocation(meshProg, 'color'), d.color)
        g.uniform1f(g.getUniformLocation(meshProg, 'useTex'), d.tex && d.hasUv ? 1 : 0)
        g.uniform1f(g.getUniformLocation(meshProg, 'useN'), d.hasN ? 1 : 0)
        g.activeTexture(g.TEXTURE0); g.bindTexture(g.TEXTURE_2D, d.tex)
        g.uniform1i(g.getUniformLocation(meshProg, 'tex'), 0)
        if (d.ibo) { g.bindBuffer(g.ELEMENT_ARRAY_BUFFER, d.ibo); g.drawElements(g.TRIANGLES, d.count, d.type, 0) }
        else g.drawArrays(g.TRIANGLES, 0, d.count)
      }
    }

    if (pins.length) {
      projected = pins.map((pin) => projectPin(vp, pin, rect.width, rect.height))
    } else if (projected.length) {
      projected = []
    }
    if (addingPin && draftPoint) {
      draftProjected = projectPoint(vp, draftPoint[0], draftPoint[1], draftPoint[2], rect.width, rect.height)
    } else if (draftProjected) {
      draftProjected = null
    }
  }

  function perspective(fov: number, aspect: number, near: number, far: number) {
    const f = 1 / Math.tan(fov / 2), nf = 1 / (near - far)
    return new Float32Array([f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) * nf, -1, 0, 0, 2 * far * near * nf, 0])
  }
  function lookAt(e: number[], c: number[], up: number[]) {
    const z = norm([e[0] - c[0], e[1] - c[1], e[2] - c[2]]), x = norm(cross(up, z)), y = cross(z, x)
    return new Float32Array([x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -dot(x, e), -dot(y, e), -dot(z, e), 1])
  }
  const cross = (a: number[], b: number[]) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
  const dot = (a: number[], b: number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
  const norm = (a: number[]) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l] }
  function mul(a: Float32Array, b: Float32Array) {
    const o = new Float32Array(16)
    for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3]
    return o
  }

  function down(e: PointerEvent) {
    canvas!.setPointerCapture(e.pointerId)
    pointers.set(e.pointerId, [e.clientX, e.clientY])
    drag = [e.clientX, e.clientY]
    tapStart = pointers.size === 1 ? [e.clientX, e.clientY] : null
    pinch = 0
  }
  function move(e: PointerEvent) {
    if (!pointers.has(e.pointerId)) return
    pointers.set(e.pointerId, [e.clientX, e.clientY])
    if (pointers.size === 2) {
      tapStart = null
      const [a, b] = [...pointers.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1])
      if (pinch) dist = Math.max(0.8, Math.min(8, dist * (pinch / d)))
      pinch = d; wake(); return
    }
    if (!drag) return
    if (tapStart && Math.hypot(e.clientX - tapStart[0], e.clientY - tapStart[1]) > 6) tapStart = null
    yaw -= (e.clientX - drag[0]) * 0.008
    pitch = Math.max(-1.5, Math.min(1.5, pitch + (e.clientY - drag[1]) * 0.006))
    drag = [e.clientX, e.clientY]; wake()
  }
  function up(e: PointerEvent) {
    const wasTap = !!tapStart && pointers.size === 1 && Math.hypot(e.clientX - tapStart[0], e.clientY - tapStart[1]) <= 6
    pointers.delete(e.pointerId)
    if (!pointers.size) { drag = null; tapStart = null }
    pinch = 0
    if (wasTap && addingPin && phase === 'ready' && canvas) {
      const rect = canvas.getBoundingClientRect()
      if (rect.width > 0 && rect.height > 0) {
        const ndcX = ((e.clientX - rect.left) / rect.width) * 2 - 1
        const ndcY = 1 - ((e.clientY - rect.top) / rect.height) * 2
        draftPoint = pick3dPoint(ndcX, ndcY, currentEye(), center, radius, 0.7, rect.width / rect.height, model, splat)
        wake()
      }
    }
  }
  function wheel(e: WheelEvent) { e.preventDefault(); dist = Math.max(0.8, Math.min(8, dist * Math.exp(e.deltaY * 0.0015))); wake() }
  function key(e: KeyboardEvent) {
    if (e.key === 'ArrowLeft') yaw += 0.15
    else if (e.key === 'ArrowRight') yaw -= 0.15
    else if (e.key === 'ArrowUp') pitch = Math.max(-1.5, pitch - 0.12)
    else if (e.key === 'ArrowDown') pitch = Math.min(1.5, pitch + 0.12)
    else if (e.key === '+' || e.key === '=') dist = Math.max(0.8, dist / 1.2)
    else if (e.key === '-') dist = Math.min(8, dist * 1.2)
    else if (e.key === '0') return reset()
    else return
    e.preventDefault(); wake()
  }
  function reset() { yaw = 0.6; pitch = 0.25; dist = 2.6; wake() }
  $effect(() => { void light; wake() })
  onMount(() => {
    void load()
    void loadPins()
    const ro = new ResizeObserver(() => wake())
    if (canvas) ro.observe(canvas)
    return () => { mounted = false; ro.disconnect(); cancelAnimationFrame(raf); disposeSpark(); gl?.getExtension('WEBGL_lose_context')?.loseContext() }
  })
</script>

<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
<div class="mb" role="application" tabindex="0" aria-roledescription={m.vw_3d()} aria-label={m.vw_model_label({ title: object.title })} onkeydown={key}>
  <canvas bind:this={canvas} class:picking={addingPin} aria-hidden="true" onpointerdown={down} onpointermove={move} onpointerup={up} onpointercancel={up} onwheel={wheel}></canvas>
  {#if phase === 'loading'}<div class="mb-wait" role="status"><span>{m.vw_model_loading({ size: sizeLabel(spec.bytes) })}</span><span class="mb-bar"><span style:transform={'scaleX(' + progress + ')'}></span></span></div>
  {:else if phase === 'failed'}<div class="mb-wait"><span>{m.vw_model_failed()}</span><button type="button" onclick={load}>{m.common_retry()}</button></div>
  {:else if phase === 'nogl'}<div class="mb-wait"><span>{m.vw_no_gl()}</span></div>{/if}
  {#if phase === 'ready'}
    {#each projected.filter((p) => p.visible) as pin (pin.id)}
      <button
        type="button"
        class="mb-pin"
        class:mb-pin-active={activePin?.id === pin.id}
        style={`left:${pin.sx}px;top:${pin.sy}px`}
        onclick={() => (activePin = activePin?.id === pin.id ? null : pin)}
      >
        <MapPin size={13} />
        <span>{pin.label}</span>
      </button>
    {/each}
    {#if addingPin && draftProjected?.visible}
      <span class="mb-pin mb-pin-draft" style={`left:${draftProjected.sx}px;top:${draftProjected.sy}px`} aria-hidden="true">
        <MapPin size={13} />
      </span>
    {/if}
    {#if activePin}
      <div class="mb-pin-card" role="dialog" aria-label={activePin.label}>
        <div class="mb-pin-head">
          <strong>{activePin.label}</strong>
          <button type="button" onclick={() => (activePin = null)} aria-label={m.vw_pin_close()}><X size={14} /></button>
        </div>
        {#if activePin.kamusWord}<p class="mb-pin-word">{m.vw_local_word()} <strong>{activePin.kamusWord}</strong></p>{/if}
        {#if activePin.note}<p class="mb-pin-note">{activePin.note}</p>{/if}
        {#if pinMsg}<small class="mb-pin-err">{pinMsg}</small>{/if}
        <div class="mb-pin-foot">
          <small>{m.vw_pinned_by({ name: activePin.authorName })}</small>
          {#if activePin.canDelete}
            <button type="button" class="mb-pin-del" disabled={deleteBusy} onclick={() => void deletePin(activePin!)}>
              <Trash2 size={12} aria-hidden="true" />{m.vw_pin_delete()}
            </button>
          {/if}
        </div>
      </div>
    {/if}
    {#if addingPin}
      <form class="mb-pin-form" onsubmit={(e) => { e.preventDefault(); void submitPin() }}>
        <div class="mb-pin-head">
          <strong>{m.vw_pin_here()}</strong>
          <button type="button" onclick={() => { addingPin = false; draftPoint = null; draftProjected = null }} aria-label={m.common_cancel()}><X size={14} /></button>
        </div>
        <small class="mb-pin-hint">{draftPoint ? m.vw_pin_picked() : m.vw_pin_tap_hint()}</small>
        <input type="text" maxlength="80" placeholder={m.vw_pin_name()} bind:value={draftLabel} required />
        <input type="text" maxlength="60" placeholder={m.vw_pin_word()} bind:value={draftWord} />
        <textarea rows="2" maxlength="500" placeholder={m.vw_pin_note()} bind:value={draftNote}></textarea>
        {#if pinMsg}<small class="mb-pin-err">{pinMsg}</small>{/if}
        <button type="submit" class="mb-pin-save" disabled={pinBusy || !draftLabel.trim()}>
          {pinBusy ? m.vw_saving() : m.vw_pin_save()}
        </button>
      </form>
    {/if}
    <div class="vw-tools">
      <button type="button" onclick={() => { addingPin = !addingPin; draftPoint = null; draftProjected = null; pinMsg = ''; wake() }} aria-pressed={addingPin} aria-label={m.vw_pin_add()} title={m.vw_pin_add()}><MapPin size={16} /></button>
      <button type="button" onclick={() => { dist = Math.max(0.8, dist / 1.25); wake() }} aria-label={m.vw_zoom_in()} title={m.vw_zoom_in()}><Plus size={16} /></button>
      <button type="button" onclick={() => { dist = Math.min(8, dist * 1.25); wake() }} aria-label={m.vw_zoom_out()} title={m.vw_zoom_out()}><Minus size={16} /></button>
      <button type="button" onclick={reset} aria-label={m.vw_reset()} title={m.vw_reset()}><RotateCcw size={15} /></button>
    </div>
    {#if model}
      <div class="vw-floating mb-light" role="radiogroup" aria-label={m.vw_light()}>
        <button type="button" role="radio" aria-checked={light === 'kamera'} onclick={() => (light = 'kamera')}>{m.vw_light_front()}</button>
        <button type="button" role="radio" aria-checked={light === 'atas'} onclick={() => (light = 'atas')}>{m.vw_light_top()}</button>
      </div>
    {/if}
    <p class="mb-scale">
      {spec.sizeCm ? spec.sizeCm.label + ' ' + spec.sizeCm.value.toLocaleString(intlLocale()) + ' cm' : m.vw_no_size()}
      {#if model} {m.vw_triangles({ count: model.triangles.toLocaleString(intlLocale()) })}{/if}
      {#if splat || sparkCount} {m.vw_splat_points({ count: (splat?.count ?? sparkCount).toLocaleString(intlLocale()) })}{/if}
      {#if pins.length} {m.vw_pins({ count: pins.length })}{/if}
    </p>
  {/if}
</div>

<style>
  .mb { position: relative; width: 100%; height: 100%; min-height: 320px; overflow: hidden; background: radial-gradient(120% 90% at 50% 40%, color-mix(in oklab, var(--foreground) 7%, var(--background)), color-mix(in oklab, var(--foreground) 2%, var(--background))); }
  canvas { display: block; width: 100%; height: 100%; cursor: grab; touch-action: none; }
  canvas:active { cursor: grabbing; }
  canvas.picking { cursor: crosshair; }
  .mb:focus-visible { outline: 2px solid var(--ring, var(--brand)); outline-offset: -2px; }
  .mb-wait { position: absolute; inset: 0; display: grid; place-content: center; justify-items: center; gap: 12px; padding: 24px; text-align: center; font-size: 14.5px; color: var(--muted-foreground); }
  .mb-wait button { min-height: 40px; padding: 0 16px; border: 1px solid var(--border); border-radius: var(--r-pill); background: var(--background); color: var(--foreground); font: inherit; font-weight: 600; cursor: pointer; }
  .mb-bar { width: 180px; height: 4px; border-radius: var(--r-pill); background: var(--border); overflow: hidden; }
  .mb-bar span { display: block; height: 100%; background: var(--foreground); transform-origin: left; transition: transform 0.2s ease-out; }
  .mb-light { left: 12px; top: 12px; }
  .mb-scale { position: absolute; left: 12px; bottom: 10px; right: 12px; margin: 0; font-size: 13px; color: var(--muted-foreground); pointer-events: none; }
  .mb-pin { position: absolute; transform: translate(-50%, -100%); display: inline-flex; align-items: center; gap: 4px; padding: 3px 9px; border-radius: var(--r-pill); border: 1px solid color-mix(in oklab, var(--foreground) 25%, transparent); background: color-mix(in oklab, var(--background) 88%, transparent); backdrop-filter: blur(6px); color: var(--foreground); font-size: 12px; font-weight: 600; cursor: pointer; box-shadow: 0 4px 12px rgb(0 0 0 / 0.2); z-index: 4; }
  .mb-pin-active { background: var(--brand, #6430ab); color: #fff; border-color: transparent; }
  .mb-pin-draft { pointer-events: none; padding: 5px; background: var(--brand, #6430ab); color: #fff; border-color: #fff; z-index: 5; }
  .mb-pin-card, .mb-pin-form { position: absolute; left: 12px; bottom: 38px; width: min(290px, calc(100% - 24px)); padding: 12px 14px; border-radius: var(--r-card); border: 1px solid var(--border); background: color-mix(in oklab, var(--background) 95%, transparent); backdrop-filter: blur(10px); color: var(--foreground); display: grid; gap: 6px; font-size: 13px; z-index: 6; box-shadow: 0 10px 28px rgb(0 0 0 / 0.28); }
  .mb-pin-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
  .mb-pin-head button { border: 0; background: transparent; color: var(--muted-foreground); cursor: pointer; padding: 2px; }
  .mb-pin-foot { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
  .mb-pin-del { display: inline-flex; align-items: center; gap: 4px; border: 1px solid color-mix(in oklab, var(--destructive, #b42318) 35%, transparent); border-radius: var(--r-pill); padding: 3px 9px; background: transparent; color: var(--destructive, #b42318); font: inherit; font-size: 12px; font-weight: 600; cursor: pointer; }
  .mb-pin-del:disabled { opacity: 0.5; cursor: default; }
  .mb-pin-hint { color: var(--muted-foreground); line-height: 1.4; }
  .mb-pin-word, .mb-pin-note { margin: 0; line-height: 1.4; }
  .mb-pin-form input, .mb-pin-form textarea { width: 100%; border: 1px solid var(--border); border-radius: var(--r-field); padding: 7px 10px; font: inherit; font-size: 13px; background: var(--background); color: var(--foreground); }
  .mb-pin-save { border: 0; border-radius: var(--r-pill); padding: 8px 16px; background: var(--brand, #6430ab); color: #fff; font: inherit; font-weight: 600; cursor: pointer; }
  .mb-pin-err { color: var(--destructive, #b42318); }
</style>
