// Headless screenshots of preview.html. Usage: npm run shots -- [name:query ...]
// e.g. npm run shots -- mine:sheet=views\&fold=1\&dive=1   (default set when no args)
// Game shots: name:app=1&map=<sea|venice|amazon|fjord>&wait=8000[&hud=1][&cam=x,y,z,lx,ly,lz (camera position, look-at)][&w=640&h=400][&colliders=1 (draw collider wireframes)][&exec=<page js>&wait2=3000]
import { createServer } from 'vite'
import puppeteer from 'puppeteer-core'
import { mkdirSync } from 'node:fs'

const DEFAULTS = [
  'open:sheet=views&fold=1&pose=1&dive=0',
  'packed:sheet=views&fold=0&pose=0&dive=0',
  'dive1:sheet=views&fold=1&pose=1&dive=1',
  'diveseq:sheet=seq',
  'front:dive=1&view=front&ortho=1',
  'diveside:dive=1&view=side&ortho=1',
  'divetop:dive=1&view=top&ortho=1',
  'packedside:fold=0&pose=0&dive=0&view=side&ortho=1',
  'packedback:fold=0&pose=0&dive=0&view=back&ortho=1',
  'openback:fold=1&pose=1&dive=0&view=top&ortho=1',
]
const shots = (process.argv.slice(2).length ? process.argv.slice(2) : DEFAULTS).map((s) => {
  const i = s.indexOf(':')
  return { name: s.slice(0, i), query: s.slice(i + 1) }
})

mkdirSync('shots', { recursive: true })
const server = await createServer({ server: { port: 0, host: '127.0.0.1' }, logLevel: 'error' })
await server.listen()
const url = server.resolvedUrls.local[0]
const browser = await puppeteer.launch({
  executablePath: process.env.CHROME_PATH ?? (process.platform === 'darwin' ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' : '/usr/bin/google-chrome'),
  args: ['--headless=new', '--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
})
let code = 0
try {
  for (const { name, query } of shots) {
    const page = await browser.newPage()
    page.on('pageerror', (e) => console.error('pageerror', e.message))
    page.on('console', (m) => m.type() === 'error' && console.error('console', m.text()))
    if (/(^|&)app=1/.test(query)) {
      // the real game (index.html), e.g. uw1:app=1&uwdebug=8,0,10&w=640&h=400&wait=12000 (uwdebug = depth,pitchDeg,speed)
      const q = new URLSearchParams(query)
      await page.setViewport({ width: +(q.get('w') ?? 640), height: +(q.get('h') ?? 400) })
      await page.goto(`${url}?${query}`)
      await page.waitForFunction('window.__gl !== undefined', { timeout: 60000 })
      await new Promise((r) => setTimeout(r, +(q.get('wait') ?? 10000)))
      // exec=<js> runs page-side after the wait (an async function body; `await import('/src/sim/world.ts')` works), then wait2 ms more
      if (q.get('exec')) {
        await page.evaluate(`(async () => {${q.get('exec')}})()`)
        await new Promise((r) => setTimeout(r, +(q.get('wait2') ?? 3000)))
      }
      if (q.get('colliders') === '1') await page.evaluate(() => (window.__cfg.debug.showColliders = true))
      if (q.get('hud') !== '1') {
        await page.evaluate(() => {
          for (const el of document.querySelectorAll('#root > *')) if (!el.querySelector('canvas')) el.style.display = 'none'
        })
      }
      await page.screenshot({ path: `shots/${name}.png` })
      console.log('saved shots/' + name + '.png')
      await page.close()
      continue
    }
    const seq = /sheet=seq/.test(query), single = !/sheet=/.test(query)
    const sheetW = seq ? 2500 : single ? 1200 : 1800
    const sheetH = seq ? 600 : single ? 800 : 1200
    await page.setViewport({ width: sheetW, height: sheetH })
    await page.goto(`${url}preview.html?${query}`)
    await page.waitForFunction('window.__ready === true', { timeout: 60000 })
    await page.screenshot({ path: `shots/${name}.png` })
    console.log('saved shots/' + name + '.png')
    await page.close()
  }
} catch (e) {
  console.error(e)
  code = 1
} finally {
  await browser.close()
  await server.close()
}
process.exit(code)
