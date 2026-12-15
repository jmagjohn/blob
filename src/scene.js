import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  Mesh,
  PerspectiveCamera,
  PlaneGeometry,
  Points,
  Quaternion,
  Raycaster,
  Scene,
  ShaderMaterial,
  SphereGeometry,
  Vector2,
  Vector3,
  Vector4,
  WebGLRenderer,
} from 'three'
import {
  BG_FRAGMENT,
  BG_VERTEX,
  BURST_FRAGMENT,
  BURST_VERTEX,
  MAX_PANELS,
  MAX_RIPPLES,
  MOTE_FRAGMENT,
  MOTE_VERTEX,
  ORB_FRAGMENT,
  ORB_VERTEX,
} from './shaders.js'

const EMOJIS = ['🕊️', '✨', '🌿', '🌸', '⭐', '🌾', '💧', '☀️', '🌈', '🤍', '🌙', '🫧']
const BURST_POOL = 360
const BURST_PER_TAP = 3
const FOV = 30
const CAMERA_Z = 6

function makeEmojiAtlas() {
  const cells = 4
  const cell = 128
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = cells * cell
  const ctx = canvas.getContext('2d')
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.font = `${cell * 0.78}px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif`
  EMOJIS.forEach((e, i) => {
    const x = (i % cells) * cell + cell / 2
    const y = Math.floor(i / cells) * cell + cell / 2 + cell * 0.04
    ctx.fillText(e, x, y)
  })
  return { texture: new CanvasTexture(canvas), cells }
}

/**
 * The whole visual: one canvas, one WebGL context.
 * @param {HTMLCanvasElement} canvas
 * @param {{ slot: HTMLElement, panels: HTMLElement[], reduceMotion: boolean, lowEnd: boolean }} opts
 */
export function createScene(canvas, { slot, panels, reduceMotion, lowEnd }) {
  const renderer = new WebGLRenderer({
    canvas,
    antialias: !lowEnd,
    alpha: false,
    powerPreference: 'high-performance',
    stencil: false,
  })
  const maxRatio = Math.min(window.devicePixelRatio || 1, lowEnd ? 1.5 : 2)
  let ratio = maxRatio
  renderer.setPixelRatio(ratio)

  const scene = new Scene()
  const camera = new PerspectiveCamera(FOV, 1, 0.1, 50)
  camera.position.z = CAMERA_Z
  const halfH = CAMERA_Z * Math.tan((FOV / 2) * (Math.PI / 180))

  // Uniforms the backdrop and the orb share, so the glass bends exactly what is behind it.
  const shared = {
    uRes: { value: new Vector2(1, 1) },
    uTime: { value: 0 },
    uPulse: { value: 0 },
  }

  // --- backdrop + glass panels (one full-screen pass) ---
  const bgUniforms = {
    ...shared,
    uOrb: { value: new Vector4() },
    uPanels: { value: Array.from({ length: MAX_PANELS }, () => new Vector4()) },
    uPanelRadius: { value: new Array(MAX_PANELS).fill(0) },
    uPanelCount: { value: 0 },
    uPx: { value: 1 },
  }
  const bg = new Mesh(
    new PlaneGeometry(2, 2),
    new ShaderMaterial({ uniforms: bgUniforms, vertexShader: BG_VERTEX, fragmentShader: BG_FRAGMENT, depthWrite: false, depthTest: false }),
  )
  bg.frustumCulled = false
  bg.renderOrder = -1
  scene.add(bg)

  // --- orb ---
  const orbUniforms = {
    ...shared,
    uAmp: { value: reduceMotion ? 0.4 : 1.0 },
    uRefract: { value: 0.16 },
    uColorA: { value: new Color(0x7c3aed) },
    uColorB: { value: new Color(0x22d3ee) },
    uColorC: { value: new Color(0xf472b6) },
    uRippleCount: { value: 0 },
    uRippleDir: { value: Array.from({ length: MAX_RIPPLES }, () => new Vector3()) },
    uRippleStart: { value: new Array(MAX_RIPPLES).fill(-100) },
    uRippleStrength: { value: new Array(MAX_RIPPLES).fill(0) },
  }
  const segments = lowEnd ? 64 : 96
  const orb = new Mesh(
    new SphereGeometry(1, segments, segments),
    new ShaderMaterial({ uniforms: orbUniforms, vertexShader: ORB_VERTEX, fragmentShader: ORB_FRAGMENT }),
  )
  scene.add(orb)

  // --- motes drifting around the orb ---
  const moteCount = reduceMotion ? 50 : lowEnd ? 90 : 150
  const motePos = new Float32Array(moteCount * 3)
  const moteSeed = new Float32Array(moteCount)
  for (let i = 0; i < moteCount; i++) {
    const r = 1.15 + Math.random() * 0.9
    const th = Math.random() * Math.PI * 2
    const ph = Math.acos(2 * Math.random() - 1)
    motePos.set([r * Math.sin(ph) * Math.cos(th), r * Math.sin(ph) * Math.sin(th), r * Math.cos(ph)], i * 3)
    moteSeed[i] = Math.random() * 6.28
  }
  const moteGeo = new BufferGeometry()
  moteGeo.setAttribute('position', new BufferAttribute(motePos, 3))
  moteGeo.setAttribute('aSeed', new BufferAttribute(moteSeed, 1))
  const moteUniforms = { uTime: shared.uTime, uSize: { value: 6 } }
  const motes = new Points(
    moteGeo,
    new ShaderMaterial({ uniforms: moteUniforms, vertexShader: MOTE_VERTEX, fragmentShader: MOTE_FRAGMENT, transparent: true, depthWrite: false, blending: AdditiveBlending }),
  )
  scene.add(motes)

  // --- emoji bursts: a fixed pool, written round-robin, animated in the vertex shader ---
  const atlas = makeEmojiAtlas()
  const burstGeo = new BufferGeometry()
  const bPos = new BufferAttribute(new Float32Array(BURST_POOL * 3), 3)
  const bVel = new BufferAttribute(new Float32Array(BURST_POOL * 3), 3)
  const bStart = new BufferAttribute(new Float32Array(BURST_POOL).fill(-100), 1)
  const bIndex = new BufferAttribute(new Float32Array(BURST_POOL), 1)
  const bSpin = new BufferAttribute(new Float32Array(BURST_POOL), 1)
  burstGeo.setAttribute('position', bPos)
  burstGeo.setAttribute('aVel', bVel)
  burstGeo.setAttribute('aStart', bStart)
  burstGeo.setAttribute('aIndex', bIndex)
  burstGeo.setAttribute('aSpin', bSpin)
  const burstUniforms = {
    uTime: shared.uTime,
    uSize: { value: 60 },
    uAtlas: { value: atlas.texture },
    uCells: { value: atlas.cells },
    uFadeY: { value: 1e6 },
    uFadeSpan: { value: 1 },
  }
  const bursts = new Points(
    burstGeo,
    new ShaderMaterial({ uniforms: burstUniforms, vertexShader: BURST_VERTEX, fragmentShader: BURST_FRAGMENT, transparent: true, depthWrite: false, depthTest: false }),
  )
  bursts.frustumCulled = false
  bursts.renderOrder = 10
  scene.add(bursts)
  let burstNext = 0

  // --- layout: the orb sits where the DOM slot is; panels follow their elements ---
  let W = 1
  let H = 1
  let orbRadius = 1 // world units
  let panelsDirty = true

  function layout() {
    W = window.innerWidth
    H = window.innerHeight
    renderer.setSize(W, H, false)
    camera.aspect = W / H
    camera.updateProjectionMatrix()
    const dpr = renderer.getPixelRatio()
    shared.uRes.value.set(W * dpr, H * dpr)
    bgUniforms.uPx.value = dpr
    moteUniforms.uSize.value = 6 * dpr
    burstUniforms.uSize.value = 40 * dpr
    panelsDirty = true
  }

  // The slot moves when the quote card changes height (the grid row above it shrinks or
  // grows), so the orb follows it whenever the panels are measured, not only on resize.
  function placeOrb() {
    const dpr = renderer.getPixelRatio()
    const s = slot.getBoundingClientRect()
    const cx = s.left + s.width / 2
    const cy = s.top + s.height / 2
    // The orb fills 80% of its slot: the rest is room for the ripples to swing out.
    const rPx = (Math.min(s.width, s.height) / 2) * 0.8
    orbRadius = (rPx / (H / 2)) * halfH
    orb.position.set(((cx / W) * 2 - 1) * halfH * camera.aspect, -((cy / H) * 2 - 1) * halfH, 0)
    motes.position.copy(orb.position)
    motes.scale.setScalar(orbRadius)
    bgUniforms.uOrb.value.set(cx * dpr, (H - cy) * dpr, rPx * dpr, 0)
  }

  function measurePanels() {
    placeOrb()
    const dpr = renderer.getPixelRatio()
    let n = 0
    for (const el of panels) {
      if (n >= MAX_PANELS) break
      const r = el.getBoundingClientRect()
      if (r.width < 1 || r.height < 1) continue
      bgUniforms.uPanels.value[n].set(r.left * dpr, (H - r.bottom) * dpr, r.width * dpr, r.height * dpr)
      bgUniforms.uPanelRadius.value[n] = (parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0) * dpr
      n++
    }
    bgUniforms.uPanelCount.value = n
    // Emoji fade out over the 70px below the lowest panel (the verse card), so the text stays clear.
    const lowest = Math.max(0, ...panels.map((el) => el.getBoundingClientRect().bottom))
    burstUniforms.uFadeY.value = (H - lowest) * dpr
    burstUniforms.uFadeSpan.value = 70 * dpr
    panelsDirty = false
  }

  const ro = new ResizeObserver(() => (panelsDirty = true))
  panels.forEach((el) => ro.observe(el))
  window.addEventListener('resize', layout)
  window.visualViewport?.addEventListener('resize', layout)
  layout()

  // --- interaction state ---
  const ripples = []
  let rippleCursor = 0
  let time = 0
  let rotX = 0.15
  let rotY = 0
  let velX = 0
  let velY = 0
  let dragging = false
  let squash = 0 // spring offset of the orb's scale
  let squashVel = 0
  const raycaster = new Raycaster()
  const ndc = new Vector2()
  const tmp = new Vector3()
  const invQ = new Quaternion()

  /** A tap at client coords: ripple where it lands, squash, burst. */
  function tap(clientX, clientY, strength = 1) {
    ndc.set((clientX / W) * 2 - 1, -(clientY / H) * 2 + 1)
    raycaster.setFromCamera(ndc, camera)
    const ray = raycaster.ray
    const c = orb.position
    // Ray/sphere: nearest hit, or the point of closest approach for a miss.
    const oc = tmp.copy(ray.origin).sub(c)
    const b = oc.dot(ray.direction)
    const disc = b * b - (oc.lengthSq() - orbRadius * orbRadius)
    const onOrb = disc >= 0
    const tHit = onOrb ? -b - Math.sqrt(disc) : -b
    const point = ray.at(tHit, new Vector3())
    const dir = point.clone().sub(c).normalize()
    if (!onOrb) point.copy(c).addScaledVector(dir, orbRadius)

    invQ.copy(orb.quaternion).invert()
    const local = dir.clone().applyQuaternion(invQ)
    const s = (onOrb ? 1 : 0.65) * strength
    if (ripples.length < MAX_RIPPLES) ripples.push({ dir: local, start: time, strength: s })
    else {
      ripples[rippleCursor] = { dir: local, start: time, strength: s }
      rippleCursor = (rippleCursor + 1) % MAX_RIPPLES
    }

    squashVel -= 4.2 * s
    shared.uPulse.value = Math.min(1, shared.uPulse.value + 0.45 * s)

    if (!reduceMotion) {
      for (let i = 0; i < BURST_PER_TAP; i++) {
        const k = burstNext
        burstNext = (burstNext + 1) % BURST_POOL
        const ang = Math.atan2(dir.y, dir.x) + (Math.random() - 0.5) * 2.4
        const sp = orbRadius * (0.7 + Math.random() * 0.7)
        bPos.setXYZ(k, point.x, point.y, point.z + 0.05)
        bVel.setXYZ(k, Math.cos(ang) * sp, Math.sin(ang) * sp * 0.9 + orbRadius * 0.45, orbRadius * (0.2 + Math.random() * 0.4))
        bStart.setX(k, time)
        bIndex.setX(k, Math.floor(Math.random() * EMOJIS.length))
        bSpin.setX(k, (Math.random() - 0.5) * 1.6)
      }
      bPos.needsUpdate = bVel.needsUpdate = bStart.needsUpdate = bIndex.needsUpdate = bSpin.needsUpdate = true
    }
  }

  function drag(dx, dy) {
    velY = dx * 0.008
    velX = dy * 0.008
    rotY += velY
    rotX += velX
  }

  // --- adaptive resolution: step down if frames run long, never below 1x ---
  let slowFor = 0
  function adapt(dtMs) {
    if (dtMs > 24) slowFor += dtMs
    else slowFor = Math.max(0, slowFor - dtMs * 0.5)
    if (slowFor > 1500 && ratio > 1) {
      ratio = Math.max(1, ratio - 0.25)
      renderer.setPixelRatio(ratio)
      layout()
      slowFor = 0
    }
  }

  function syncRipples() {
    let n = 0
    for (const r of ripples) {
      if (time - r.start > 8) continue
      orbUniforms.uRippleDir.value[n].copy(r.dir)
      orbUniforms.uRippleStart.value[n] = r.start
      orbUniforms.uRippleStrength.value[n] = r.strength
      n++
    }
    orbUniforms.uRippleCount.value = n
  }

  let last = performance.now()
  let raf = 0
  function frame(now) {
    raf = requestAnimationFrame(frame)
    const dtMs = now - last
    last = now
    const dt = Math.min(0.05, dtMs / 1000)
    time += dt
    shared.uTime.value = time
    shared.uPulse.value *= Math.exp(-dt * 2.2)
    adapt(dtMs)
    if (panelsDirty) measurePanels()
    syncRipples()

    rotY += velY
    rotX += velX
    velX *= 0.93
    velY *= 0.93
    rotX = Math.max(-1.1, Math.min(1.1, rotX))
    if (!dragging) {
      rotY += reduceMotion ? 0.0006 : 0.0022
      rotX += (0.15 - rotX) * 0.01
    }
    orb.rotation.set(rotX, rotY, 0)
    motes.rotation.y += dt * 0.05
    motes.rotation.x = Math.sin(time * 0.1) * 0.15

    // Squash spring: kicked by taps, settles with a little wobble.
    squashVel += (-90 * squash - 9 * squashVel) * dt
    squash += squashVel * dt
    squash = Math.max(-0.18, Math.min(0.14, squash))
    const sx = 1 + squash * 0.6
    orb.scale.set(orbRadius * sx, orbRadius * (1 + squash), orbRadius * sx)

    renderer.render(scene, camera)
  }

  return {
    start() {
      last = performance.now()
      raf = requestAnimationFrame(frame)
    },
    stop() {
      cancelAnimationFrame(raf)
    },
    tap,
    drag,
    setDragging(v) {
      dragging = v
      if (v) velX = velY = 0
    },
    tapCentre(strength) {
      const s = slot.getBoundingClientRect()
      tap(s.left + s.width / 2, s.top + s.height * 0.4, strength)
    },
    relayout: layout,
  }
}
