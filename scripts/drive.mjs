// Drives a real towed dive in the game page (sim stepped by script, rendered live) and screenshots milestones.
import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'
// usage: npm run drive [-- dive|ride|selfdive] [root]   (default scenario: dive, the boat-led towed dive)
const SCENARIOS = ['dive', 'ride', 'selfdive']
const args = process.argv.slice(2)
const scenario = args.find((a) => SCENARIOS.includes(a)) ?? 'dive'
const root = args.find((a) => !SCENARIOS.includes(a)) ?? process.cwd()
const req = createRequire(root + '/package.json')
const { createServer } = await import(pathToFileURL(req.resolve('vite')).href)
const puppeteer = (await import(pathToFileURL(req.resolve('puppeteer-core')).href)).default
process.chdir(root)
const server = await createServer({ root, server: { port: 0, host: '127.0.0.1' }, logLevel: 'error' })
await server.listen()
const url = server.resolvedUrls.local[0]
const browser = await puppeteer.launch({
  executablePath: process.env.CHROME_PATH ?? (process.platform === 'darwin' ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' : '/usr/bin/google-chrome'),
  args: ['--headless=new', '--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
})
const page = await browser.newPage()
page.on('pageerror', (e) => console.error('pageerror', e.message))
await page.setViewport({ width: 800, height: 500 })
await page.goto(url)
await page.waitForFunction('window.__gl !== undefined', { timeout: 60000 })
await new Promise((r) => setTimeout(r, 4000))
await page.evaluate(async () => {
  const { world } = await import('/src/sim/world.ts')
  const { config } = await import('/src/game/config.ts')
  config.debug.paused = true
  window.__w = world
  window.__cfg = config
  for (const el of document.querySelectorAll('#root > *')) if (!el.querySelector('canvas')) el.style.display = 'none'
})
// run sim seconds, spread over animation frames so the camera springs follow
async function run(seconds, setup, until) {
  return page.evaluate(async (seconds, setup, until) => {
    const w = window.__w, inp = w.game.input
    const f = new Function('w', 'inp', setup)
    const u = until ? new Function('w', until) : null
    const n = Math.round(seconds * 60)
    let i = 0
    while (i < n) {
      for (let k = 0; k < 6 && i < n; k++, i++) {
        f(w, inp)
        w.step(1 / 60)
        inp.action = false
        if (u && u(w)) return { stopped: true, t: w.time }
      }
      await new Promise((r) => requestAnimationFrame(r))
    }
    return { stopped: false, t: w.time }
  }, seconds, setup, until)
}
const state = () => page.evaluate(() => {
  const w = window.__w, b = w.towboat, g = w.tow.glider
  return { st: w.game.state, boatDepth: +b.depth.toFixed(1), boatPitch: +(b.pitch * 57.3).toFixed(0), boatSpd: +b.speed.toFixed(1),
    gAlt: +g.altitude.toFixed(1), dive: +w.rider.dive.toFixed(2), folded: g.folded, crashed: g.crashed, L: +w.tow.rope.L.toFixed(1), uw: window.__uw && { depth: +window.__uw.depth.toFixed(2), amt: +window.__uw.amount.toFixed(2) } }
})
const shot = async (n) => { await new Promise((r) => setTimeout(r, 1500)); await page.screenshot({ path: `${root}/shots/${n}.png` }); console.log(n, JSON.stringify(await state())) }

async function dive() {
  await run(25, 'inp.leverDir = 1', 'return w.towboat.speed > window.__cfg.game.launchSpeed + 0.5')
  await run(1 / 60, 'inp.action = true')
  await run(3, 'inp.leverDir = 1')
  await run(30, 'inp.leverDir = 1; inp.winch = 1', 'return w.tow.rope.L >= 30')
  await run(5, 'inp.leverDir = 1; inp.winch = 0')
  await shot('drive1-towed')
  await run(0.6, 'inp.depthCmd = -1')
  await run(4, 'inp.depthCmd = 0')
  await shot('drive2-diving')
  await run(4, 'inp.depthCmd = 0', 'return w.towboat.depth > 8')
  await run(0.35, 'inp.depthCmd = 1')
  await run(5, 'inp.depthCmd = 0')
  await shot('drive3-under')
  await run(0.5, 'inp.depthCmd = 1; inp.leverDir = 0.3')
  await run(8, 'inp.depthCmd = 0; inp.leverDir = 0.3', 'return w.towboat.depth < 0.5')
  await shot('drive4-surfacing')
  await run(6, 'inp.depthCmd = 0; inp.leverDir = w.rider.diveTarget < 0.5 ? 1 : 0.3')
  await shot('drive5-after')
}
// ride: the boat dives with the rider still on the deck (folds), then launches folded, follows under water, surfaces, reopens
async function ride() {
  await run(8, 'inp.leverDir = 1')
  await shot('ride1-surface')
  await run(3, 'inp.leverDir = 1; inp.depthCmd = -1')
  await run(1, 'inp.leverDir = 1; inp.depthCmd = 0')
  await shot('ride2-riding-under')
  await run(1 / 60, 'inp.leverDir = 1; inp.action = true')
  await run(2, 'inp.leverDir = 1')
  await shot('ride3-launched-folded')
  await run(4, 'inp.leverDir = 1')
  await shot('ride4-following')
  await run(0.4, 'inp.leverDir = 0.3; inp.depthCmd = 1')
  await run(25, 'inp.leverDir = 0.3; inp.depthCmd = 0', 'return w.towboat.depth < 0.5')
  await shot('ride5-surfacing')
  await run(6, 'inp.leverDir = w.rider.diveTarget < 0.5 ? 1 : 0.3')
  await shot('ride6-after')
}
// selfdive: the boat stays on the surface; the rider holds S, folds, dives by itself, flies under water, then W brings it out
async function selfdive() {
  await run(25, 'inp.leverDir = 1', 'return w.towboat.speed > window.__cfg.game.launchSpeed + 0.5')
  await run(1 / 60, 'inp.action = true')
  await run(3, 'inp.leverDir = 1')
  await run(30, 'inp.leverDir = 1; inp.winch = 1', 'return w.tow.rope.L >= 30')
  await run(6, 'inp.leverDir = 0.75; inp.winch = 0; inp.pitch = w.tow.glider.altitude < 7 ? 1 : 0')
  await shot('selfdive1-towed')
  await run(3, 'inp.leverDir = 0.75; inp.pitch = -1', 'return w.tow.glider.altitude < 1.5')
  await shot('selfdive2-entry')
  await run(2.5, 'inp.leverDir = 0.75; inp.pitch = -1')
  await shot('selfdive3-under')
  await run(3, 'inp.leverDir = 0.75; inp.pitch = -1')
  await shot('selfdive4-gliding')
  await run(3, 'inp.leverDir = 0.75; inp.pitch = 1', 'return w.tow.glider.altitude > -1.5')
  await shot('selfdive5-exit')
  await run(6, 'inp.leverDir = 0.75; inp.pitch = 0')
  await shot('selfdive6-after')
}
const scenarios = { dive, ride, selfdive }
await scenarios[scenario]()
await browser.close(); await server.close(); process.exit(0)
