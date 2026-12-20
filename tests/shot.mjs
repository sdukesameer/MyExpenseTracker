#!/usr/bin/env node
// Screenshot pages of the mock-backed dev server (npm run dev:mock), signed in.
//   node tests/shot.mjs <outDir> [path ...] [--mobile] [--light] [--base=http://localhost:5174]
// Prints console errors. A dev aid, not part of the test suite.
import puppeteer from 'puppeteer-core'
import { existsSync, mkdirSync } from 'node:fs'

const args = process.argv.slice(2)
const out = args.find((a) => !a.startsWith('-') ) ?? 'tests/screenshots'
const paths = args.filter((a) => !a.startsWith('-')).slice(1)
const mobile = args.includes('--mobile')
const light = args.includes('--light')
const base = (args.find((a) => a.startsWith('--base=')) ?? '--base=http://localhost:5174').slice(7)
const chrome = process.env.CHROME_PATH ?? ['C:/Program Files/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find(existsSync)
mkdirSync(out, { recursive: true })

const browser = await puppeteer.launch({ executablePath: chrome, headless: true, args: ['--no-sandbox'] })
const page = await browser.newPage()
await page.setViewport(mobile ? { width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true } : { width: 1440, height: 960, deviceScaleFactor: 1 })
page.on('console', (m) => m.type() === 'error' && console.log('console.error:', m.text()))
page.on('pageerror', (e) => console.log('pageerror:', e.message))
await page.evaluateOnNewDocument((light) => localStorage.setItem('et:device:theme', JSON.stringify(light ? 'light' : 'dark')), light)
await page.goto(base + '/', { waitUntil: 'networkidle0' })
const demo = await page.$$eval('button', (bs) => bs.findIndex((b) => /demo/i.test(b.textContent)))
if (demo >= 0) {
  await page.evaluate((i) => document.querySelectorAll('button')[i].click(), demo)
  await new Promise((r) => setTimeout(r, 1500))
}
for (const p of paths.length ? paths : ['/']) {
  await page.goto(base + p, { waitUntil: 'networkidle0' })
  await new Promise((r) => setTimeout(r, 1200))
  const name = (p.replace(/[^a-z0-9]+/gi, '_').replace(/^_|_$/g, '') || 'home') + (mobile ? '-m' : '') + (light ? '-light' : '')
  await page.screenshot({ path: `${out}/${name}.png`, fullPage: true })
  console.log('saved', `${out}/${name}.png`)
}
await browser.close()
