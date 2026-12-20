// Headless screenshots of preview.html. Usage: npm run shots -- [name:query ...]
// e.g. npm run shots -- mine:sheet=views\&fold=1\&dive=1   (default set when no args)
import { createServer } from 'vite'
import puppeteer from 'puppeteer-core'
import { mkdirSync } from 'node:fs'

const DEFAULTS = [
  'open:sheet=views&fold=1&pose=1&dive=0',
  'packed:sheet=views&fold=0&pose=0&dive=0',
  'dive1:sheet=views&fold=1&pose=1&dive=1',
  'diveseq:sheet=seq',
  'front:dive=1&view=front&ortho=1',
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
