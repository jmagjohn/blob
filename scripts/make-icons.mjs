// Renders the app icons (a glass orb on the night backdrop) to PNG with Playwright.
// Run: npm run icons   (needs `playwright` with Chromium available)
import { createRequire } from 'node:module'
// Loaded with require so a globally installed Playwright (NODE_PATH) also works.
const { chromium } = createRequire(import.meta.url)('playwright')
import { writeFileSync } from 'node:fs'

const orb = (size, inset) => `<!doctype html><html><body style="margin:0">
<div style="width:${size}px;height:${size}px;position:relative;overflow:hidden;
  background:radial-gradient(circle at 22% 18%,#4c1d95 0,transparent 55%),radial-gradient(circle at 85% 88%,#0e7490 0,transparent 55%),#06061a">
  <div style="position:absolute;inset:${inset}%;border-radius:50%;
    background:
      radial-gradient(circle at 34% 28%,rgba(255,255,255,.95) 0,rgba(255,255,255,0) 14%),
      radial-gradient(circle at 62% 72%,rgba(34,211,238,.85) 0,transparent 45%),
      radial-gradient(circle at 30% 70%,rgba(244,114,182,.8) 0,transparent 45%),
      radial-gradient(circle at 50% 45%,#8b5cf6 0,#5b21b6 70%);
    box-shadow:0 0 ${size * 0.12}px rgba(139,92,246,.75),inset 0 0 ${size * 0.05}px rgba(255,255,255,.55),inset ${-size * 0.03}px ${-size * 0.04}px ${size * 0.08}px rgba(10,5,40,.45)"></div>
</div></body></html>`

const browser = await chromium.launch()
const page = await browser.newPage()
for (const [file, size, inset] of [
  ['icon-192.png', 192, 14],
  ['icon-512.png', 512, 14],
  ['icon-maskable-512.png', 512, 24],
  ['apple-touch-icon.png', 180, 14],
]) {
  await page.setViewportSize({ width: size, height: size })
  await page.setContent(orb(size, inset))
  writeFileSync(`public/icons/${file}`, await page.screenshot({ type: 'png' }))
}
await browser.close()
console.log('icons written to public/icons/')
