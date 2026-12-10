# breathe

A glass blob to tap when you need a breather. Installable PWA, works offline.

- `npm install`, then `npm run dev` to work on it.
- `npm run build` before anything ships: Vercel runs it and serves `dist/` (see `vercel.json`).
- `npm run icons` redraws the app icons in `public/icons/` (needs Playwright).

On iPhone: open the site in Safari → Share → Add to Home Screen.

Everything visual is one WebGL canvas (`src/scene.js`, `src/shaders.js`): the aurora, the
glass orb that refracts it, the emoji bursts and the glass behind the text.
