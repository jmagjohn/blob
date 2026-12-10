import './style.css'
import { createScene } from './scene.js'
import { QUOTES } from './quotes.js'

const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches
const lowEnd = (navigator.hardwareConcurrency ?? 8) <= 4 || (navigator.deviceMemory ?? 8) <= 3

const canvas = document.getElementById('stage')
const slot = document.getElementById('orb-slot')
const key = document.getElementById('orb-key')
const quoteEl = document.getElementById('quote')
const hint = document.getElementById('hint')
const panels = [...document.querySelectorAll('.glass')]

// --- Block every kind of browser zoom and gesture: this app is for spamming taps ---
const stop = (e) => e.preventDefault()
// iOS pinch (Safari's own gesture events).
for (const type of ['gesturestart', 'gesturechange', 'gestureend']) document.addEventListener(type, stop, { passive: false })
document.addEventListener('dblclick', stop, { passive: false })
document.addEventListener('contextmenu', stop)
// Older iOS ignores touch-action for double-tap zoom: cancel a touchend that follows another quickly.
let lastTouchEnd = 0
document.addEventListener(
  'touchend',
  (e) => {
    const now = e.timeStamp
    if (now - lastTouchEnd < 400) e.preventDefault()
    lastTouchEnd = now
  },
  { passive: false },
)
document.addEventListener('touchmove', stop, { passive: false })

// --- Verses: a new one only once the last has had time to be read, however fast the taps come ---
const verseText = quoteEl.querySelector('.quote-text')
const verseRef = quoteEl.querySelector('.quote-ref')
let order = []
let at = 0
let lastQuote = -Infinity
let readFor = 0
function nextQuote(animate = true) {
  if (at >= order.length) {
    order = QUOTES.map((_, i) => i)
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1))
      ;[order[i], order[j]] = [order[j], order[i]]
    }
    at = 0
  }
  const { text, ref } = QUOTES[order[at++]]
  lastQuote = performance.now()
  // About a quarter second per word, between 3.5 and 8 seconds.
  readFor = Math.min(8000, Math.max(3500, text.split(/\s+/).length * 260))
  const show = () => {
    verseText.textContent = text
    verseRef.textContent = ref
  }
  if (!animate || reduceMotion) return show()
  quoteEl.classList.add('is-swapping')
  setTimeout(() => {
    show()
    quoteEl.classList.remove('is-swapping')
  }, 300)
}
nextQuote(false)

let taps = 0
function afterTap() {
  taps++
  if (taps === 3) hint.classList.add('is-gone')
  if (performance.now() - lastQuote > readFor) nextQuote()
  // Android only; iOS Safari has no vibration API.
  navigator.vibrate?.(8)
}

// --- Scene, or the CSS fallback when WebGL is unavailable ---
let scene = null
try {
  scene = createScene(canvas, { slot, panels, reduceMotion, lowEnd })
  scene.start()
  canvas.addEventListener('webglcontextlost', (e) => {
    e.preventDefault()
    scene.stop()
  })
  canvas.addEventListener('webglcontextrestored', () => location.reload())
} catch (err) {
  console.warn('WebGL unavailable, using the CSS blob.', err)
  document.documentElement.classList.add('no-webgl')
}

// --- Input: every finger, on touch-down, anywhere on screen ---
let dragId = null
let lastX = 0
let lastY = 0
let moved = 0

document.addEventListener(
  'pointerdown',
  (e) => {
    e.preventDefault()
    if (scene) scene.tap(e.clientX, e.clientY)
    else pressFallback()
    afterTap()
    if (dragId === null) {
      dragId = e.pointerId
      lastX = e.clientX
      lastY = e.clientY
      moved = 0
    }
  },
  { passive: false },
)

document.addEventListener('pointermove', (e) => {
  if (e.pointerId !== dragId || !scene) return
  const dx = e.clientX - lastX
  const dy = e.clientY - lastY
  lastX = e.clientX
  lastY = e.clientY
  moved += Math.abs(dx) + Math.abs(dy)
  // A shaky tap is still a tap: spin only once the finger has really travelled.
  if (moved > 10) {
    scene.setDragging(true)
    scene.drag(dx, dy)
  }
})

function endDrag(e) {
  if (e.pointerId !== dragId) return
  dragId = null
  scene?.setDragging(false)
}
document.addEventListener('pointerup', endDrag)
document.addEventListener('pointercancel', endDrag)

key.addEventListener('keydown', (e) => {
  if (e.key !== 'Enter' && e.key !== ' ') return
  e.preventDefault()
  if (scene) scene.tapCentre(1)
  else pressFallback()
  afterTap()
})

function pressFallback() {
  const root = document.documentElement
  root.classList.add('is-pressed')
  setTimeout(() => root.classList.remove('is-pressed'), 140)
}

// Relayout once fonts land (the quote card's height can change).
document.fonts?.ready.then(() => scene?.relayout())
