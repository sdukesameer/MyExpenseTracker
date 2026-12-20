#!/usr/bin/env node
/* ---------------------------------------------------------------------------
   Browser suite: drives the real app (built with --mode e2e, so Supabase is the
   in-memory fake in tests/mock-supabase.ts) in your local Chrome.

     npm run test:e2e            (builds dist-e2e/, then runs this)

   The server applies the production Content-Security-Policy from
   dist-e2e/_headers, so a CSP violation anywhere fails the run, as does any
   console error, page error or failed same-origin request.
   --------------------------------------------------------------------------- */

import puppeteer from 'puppeteer-core'
import { createServer } from 'node:http'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { extname, join, normalize } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = fileURLToPath(new URL('../dist-e2e/', import.meta.url))
if (!existsSync(ROOT)) {
  console.error('dist-e2e/ is missing — run `npm run build:e2e` first (npm run test:e2e does both).')
  process.exit(1)
}
const CSP = readFileSync(join(ROOT, '_headers'), 'utf8').match(/Content-Security-Policy:\s*(.+)/)[1].replace(/\s*upgrade-insecure-requests/, '')
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json', '.json': 'application/json' }

const server = createServer((req, res) => {
  const path = decodeURIComponent(new URL(req.url, 'http://x').pathname)
  let file = normalize(join(ROOT, path))
  if (!file.startsWith(normalize(ROOT))) return res.writeHead(403).end()
  if (path.startsWith('/.netlify/')) return res.writeHead(404, { 'Content-Type': 'application/json' }).end('{"error":"not_found"}')
  if (!existsSync(file) || statSync(file).isDirectory()) file = join(ROOT, 'index.html')
  res.writeHead(200, { 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream', 'Content-Security-Policy': CSP, 'X-Frame-Options': 'DENY' })
  res.end(readFileSync(file))
})
await new Promise((r) => server.listen(0, '127.0.0.1', r))
const BASE = `http://127.0.0.1:${server.address().port}`

const chrome = process.env.CHROME_PATH ?? ['C:/Program Files/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome', '/usr/bin/chromium', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find(existsSync)
if (!chrome) {
  console.error('No Chrome found; set CHROME_PATH.')
  process.exit(1)
}
const browser = await puppeteer.launch({ executablePath: chrome, headless: true, args: ['--no-sandbox'] })

let failures = 0
let passes = 0
function check(name, ok, detail = '') {
  if (ok) passes++
  else {
    failures++
    console.log(`  ✖ ${name}${detail ? ` — ${detail}` : ''}`)
  }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

/** A fresh signed-out page, with error capture and optionally a pinned clock / timezone. */
async function newPage({ mobile = false, now = null, tz = null } = {}) {
  const ctx = await browser.createBrowserContext()
  const page = await ctx.newPage()
  page.errors = []
  page.on('console', (m) => m.type() === 'error' && !/Failed to load resource.*404/.test(m.text()) && page.errors.push(`console: ${m.text()}`))
  page.on('pageerror', (e) => page.errors.push(`pageerror: ${e.message}`))
  page.on('requestfailed', (r) => r.url().startsWith(BASE) && page.errors.push(`requestfailed: ${r.url()}`))
  if (tz) await page.emulateTimezone(tz)
  await page.setViewport(mobile ? { width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true } : { width: 1366, height: 900 })
  await page.evaluateOnNewDocument((now) => {
    document.addEventListener('securitypolicyviolation', (e) => console.error(`CSP violation: ${e.violatedDirective} ${e.blockedURI}`))
    if (now) {
      const fixed = new Date(now).getTime()
      const Real = Date
      globalThis.__E2E_NOW__ = now
      globalThis.Date = class extends Real {
        constructor(...a) {
          super(...(a.length ? a : [fixed]))
        }
        static now() {
          return fixed
        }
      }
    }
  }, now)
  return { page, ctx }
}

async function signIn(page) {
  await page.goto(BASE + '/', { waitUntil: 'networkidle0' })
  await clickText(page, 'button', /demo/i)
  await page.waitForFunction(() => /Spent in/.test(document.body.innerText), { timeout: 8000 })
}
async function clickText(page, selector, re) {
  const ok = await page.$$eval(selector, (els, src) => {
    const el = els.find((e) => new RegExp(src, 'i').test(e.textContent ?? '') && e.offsetParent !== null)
    el?.click()
    return !!el
  }, re.source)
  if (!ok) throw new Error(`No ${selector} matching ${re}`)
}
const text = (page) => page.evaluate(() => document.body.innerText)

async function step(name, fn) {
  try {
    await fn()
  } catch (e) {
    check(name, false, e.message)
  }
}

console.log(`e2e against ${BASE}`)

/* 1. Signing in ------------------------------------------------------------ */
await step('sign in', async () => {
  const { page, ctx } = await newPage()
  await page.goto(BASE + '/', { waitUntil: 'networkidle0' })
  check('sign-in screen shows', /Welcome back/.test(await text(page)))
  await page.type('input[type=email]', 'test.expenses@yopmail.com')
  await page.type('input[type=password]', 'wrong')
  await clickText(page, 'button[type=submit]', /sign in/i)
  await page.waitForFunction(() => /Invalid login/.test(document.body.innerText), { timeout: 4000 })
  check('a wrong password is reported', true)
  await clickText(page, 'button', /demo/i)
  await page.waitForFunction(() => /Spent in/.test(document.body.innerText), { timeout: 8000 })
  check('demo sign-in reaches Home', true)
  check('no errors while signing in', !page.errors.length, page.errors.join(' | '))
  await ctx.close()
})

/* 2. Home, quick add, XSS ---------------------------------------------------- */
await step('home + quick add', async () => {
  const { page, ctx } = await newPage()
  await signIn(page)
  const body = await text(page)
  check('hero shows the month total', /Spent in \w+\s*\n?₹[\d,]+/.test(body))
  check('capture inbox shows pending payments', /SWIGGY/.test(body))
  check('recurring due card shows', /House rent/.test(body))

  const input = await page.$('input[placeholder*="450"]')
  check('quick add box exists', !!input)
  await input.type('437 test lunch Food')
  await page.keyboard.press('Enter')
  await page.waitForFunction(() => /test lunch/.test(document.body.innerText), { timeout: 5000 })
  check('quick add files an expense', /₹437/.test(await text(page)))

  // Markup typed into a note must come back as text, never as HTML.
  await page.evaluate(() => (window.__xss = 0))
  await input.click({ clickCount: 3 })
  await input.type('99 <img src=x onerror="window.__xss=1"> Food')
  await page.keyboard.press('Enter')
  await sleep(1200)
  const xss = await page.evaluate(() => ({ ran: window.__xss, img: !!document.querySelector('img[src="x"]') }))
  check('note markup is not executed', xss.ran === 0 && !xss.img, JSON.stringify(xss))
  check('no errors on Home', !page.errors.length, page.errors.join(' | '))
  await ctx.close()
})

/* 3. Every route, desktop and phone --------------------------------------------- */
const ROUTES = ['/', '/activity', '/insights', '/budget', '/settings', '/help', '/admin']
for (const mobile of [false, true]) {
  await step(`routes ${mobile ? 'phone' : 'desktop'}`, async () => {
    const { page, ctx } = await newPage({ mobile })
    await signIn(page)
    for (const r of ROUTES) {
      await page.goto(BASE + r, { waitUntil: 'networkidle0' })
      await sleep(700)
      const t = await text(page)
      check(`${r} renders (${mobile ? 'phone' : 'desktop'})`, t.length > 200 && !/Something went wrong/.test(t))
      if (mobile) {
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
        check(`${r} has no sideways scroll on a phone`, overflow <= 1, `${overflow}px`)
        const small = await page.evaluate(() =>
          [...document.querySelectorAll('input:not([type=checkbox]):not([type=radio]):not([type=file]), select, textarea')]
            .filter((e) => e.offsetParent !== null && parseFloat(getComputedStyle(e).fontSize) < 16)
            .map((e) => e.name || e.placeholder || e.tagName),
        )
        check(`${r} inputs are 16px+ (no iOS zoom)`, !small.length, small.join(', '))
      }
    }
    check(`no errors across routes (${mobile ? 'phone' : 'desktop'})`, !page.errors.length, page.errors.slice(0, 3).join(' | '))
    await ctx.close()
  })
}

/* 4. Search, add sheet, theme ----------------------------------------------------- */
await step('search + sheets', async () => {
  const { page, ctx } = await newPage()
  await signIn(page)
  await page.keyboard.down('Control')
  await page.keyboard.press('k')
  await page.keyboard.up('Control')
  await page.waitForSelector('[role=dialog]', { timeout: 3000 })
  await page.keyboard.type('rent')
  await sleep(400)
  check('search finds House rent', /House rent/.test(await page.$eval('[role=dialog]', (d) => d.innerText)))
  await page.keyboard.press('Escape')
  await sleep(300)
  check('Escape closes search', !(await page.$('[role=dialog]')))

  await page.goto(BASE + '/?add=1', { waitUntil: 'networkidle0' })
  await page.waitForSelector('[role=dialog]', { timeout: 3000 })
  check('?add=1 opens the add sheet', true)
  check('?add=1 is removed from the URL', !page.url().includes('add=1'))
  await page.keyboard.press('Escape')

  await page.goto(BASE + '/settings', { waitUntil: 'networkidle0' })
  await page.click('[role=radio] [aria-label="Light"]').catch(() => undefined)
  await sleep(300)
  check('theme switches to light', (await page.evaluate(() => document.documentElement.dataset.theme)) === 'light')
  check('no errors in search/sheets', !page.errors.length, page.errors.join(' | '))
  await ctx.close()
})

/* 5. The clock: 19:00 IST on the 31st, seen from a device in Los Angeles --------- */
await step('IST month edge', async () => {
  // 31 Aug 2026 19:00 IST — when 1.0 rolled the dashboard into September.
  const { page, ctx } = await newPage({ now: '2026-08-31T13:30:00Z', tz: 'America/Los_Angeles' })
  await signIn(page)
  check('Home is still on August in IST', /Spent in August/.test(await text(page)))
  await ctx.close()
})

await browser.close()
server.close()
console.log(`\n${passes} passed, ${failures} failed`)
process.exit(failures ? 1 : 0)
