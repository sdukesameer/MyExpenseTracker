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
/**
 * One finger from a to b in `ms`, holding still for `rest` ms before it lifts.
 * The times are written on the events, so a slow computer cannot turn a flick
 * into a rest.
 */
const swipe = async (page, [x, y], [toX, toY], { ms = 60, rest = 0 } = {}) => {
  const cdp = await page.createCDPSession()
  const began = Date.now()
  const send = (type, at, ...touchPoints) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints, timestamp: (began + at) / 1000 })
  const steps = 6
  await send('touchStart', 0, { x, y })
  for (let i = 1; i <= steps; i++) await send('touchMove', (ms / steps) * i, { x: x + ((toX - x) * i) / steps, y: y + ((toY - y) * i) / steps })
  await send('touchEnd', ms + rest + 1)
  await cdp.detach()
  await sleep(450)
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
  check('sign-in screen shows', /Pick up where you left off/.test(await text(page)))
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

/* 1b. The offline worker taking over a first visit must not reload what is being typed -- */
await step('first visit', async () => {
  const { page, ctx } = await newPage()
  await page.goto(BASE + '/', { waitUntil: 'load' })
  await page.evaluate(() => (window.__same = true))
  for (let i = 0; i < 40 && !(await page.evaluate(() => !!navigator.serviceWorker.controller).catch(() => false)); i++) await sleep(100)
  await sleep(700)
  const seen = await page.evaluate(() => ({ same: window.__same === true, worker: !!navigator.serviceWorker.controller }))
  check('a first visit is not reloaded under you', seen.same && seen.worker, JSON.stringify(seen))
  await ctx.close()
})

/* 2. Home, quick add, XSS ---------------------------------------------------- */
await step('home + quick add', async () => {
  const { page, ctx } = await newPage()
  await signIn(page)
  // Notices show together, once their own requests are in.
  await page.waitForFunction(() => /SWIGGY/.test(document.body.innerText), { timeout: 8000 })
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
        // Not innerWidth: a phone zooms out to fit a page that is too wide, and innerWidth grows with it.
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.screen.width)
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

  await page.goto(BASE + '/settings#appearance', { waitUntil: 'networkidle0' })
  await page.click('[role=radio] [aria-label="Light"]').catch(() => undefined)
  await sleep(300)
  check('theme switches to light', (await page.evaluate(() => document.documentElement.dataset.theme)) === 'light')
  check('no errors in search/sheets', !page.errors.length, page.errors.join(' | '))
  await ctx.close()
})

/* 4b. Captured payments: one-tap save, undo, naming, the quiet warning ------------ */
await step('capture inbox', async () => {
  const { page, ctx } = await newPage({ mobile: true })
  await signIn(page)
  await page.waitForFunction(() => /Save as Food/.test(document.body.innerText), { timeout: 5000 })
  let t = await text(page)
  check('a forwarder silent for days is reported', /Nothing from Gmail for \d+ days/.test(t))
  check('a long inbox is folded', /Show all 4/.test(t))
  check('what falls due soon shows', /coming up/.test(t) || /recurring (is|are) due/.test(t))
  check('a monthly habit is suggested as recurring', /“Gym membership” looks monthly/.test(t))

  const pending = () => page.evaluate(() => globalThis.__mockState.captured_expenses.filter((c) => c.status === 'pending').length)
  const logged = () => page.evaluate(() => globalThis.__mockState.expenses.filter((e) => e.note === 'Team dinner').length)
  await clickText(page, 'button', /Save as Food/)
  await page.waitForFunction(() => /Added ₹450.*Team dinner/.test(document.body.innerText), { timeout: 5000 })
  await sleep(300)
  check('one tap files it and clears it', (await pending()) === 3 && (await logged()) === 1)
  await clickText(page, 'button', /^Undo$/)
  await sleep(800)
  check('undo removes the expense and brings the payment back', (await pending()) === 4 && (await logged()) === 0)

  await clickText(page, 'button', /Show all 4/)
  await clickText(page, 'button', /^\s*Name the shop/)
  await page.type('input[aria-label="Shop name"]', 'Chai stall')
  await page.keyboard.press('Enter')
  await page.waitForFunction(() => /₹60 · Chai stall/.test(document.body.innerText), { timeout: 5000 })
  check('a payment with no shop can be named', true)

  await page.evaluate(() => [...document.querySelectorAll('li')].find((l) => /AMAZON PAY/.test(l.innerText)).querySelectorAll('button').forEach((b) => /Rename the shop/.test(b.textContent) && b.click()))
  await page.waitForSelector('input[aria-label="Shop name"]')
  await page.$eval('input[aria-label="Shop name"]', (i) => (i.focus(), i.select()))
  await page.keyboard.type('Amazon')
  await page.keyboard.press('Enter')
  await page.waitForFunction(() => /₹1,299 · Amazon\n/.test(document.body.innerText), { timeout: 5000 })
  await page.waitForFunction(() => globalThis.__mockState.user_profiles[0].settings.shopNames?.['amazon pay'], { timeout: 3000 })
  check('a renamed shop is remembered in settings', (await page.evaluate(() => globalThis.__mockState.user_profiles[0].settings.shopNames?.['amazon pay'])) === 'Amazon')
  check('no errors in the inbox', !page.errors.length, page.errors.join(' | '))
  await ctx.close()
})

/* 4c. Settings fold, the photo, and the Help checklist ---------------------------- */
await step('settings + photo + help', async () => {
  const { page, ctx } = await newPage({ mobile: true })
  await signIn(page)
  await page.goto(BASE + '/settings', { waitUntil: 'networkidle0' })
  const bodies = () => page.$$eval('[id$="-body"]', (els) => els.map((e) => e.id))
  check('every section starts folded', (await bodies()).length === 0)
  await clickText(page, 'button[aria-expanded]', /^Appearance/)
  await sleep(200)
  await clickText(page, 'button[aria-expanded]', /^Categories/)
  await sleep(200)
  check('opening one folds the other', (await bodies()).join() === 'categories-body', (await bodies()).join())
  check('and the URL names it', page.url().endsWith('/settings#categories'))
  check('long category list is cut short', /Show all 10/.test(await text(page)))

  // The nightly "payments waiting" push: on unless switched off.
  await clickText(page, 'button[aria-expanded]', /^Notifications/)
  await page.waitForSelector('[role="switch"][aria-label="Payments waiting"]')
  const waiting = () => page.$eval('[role="switch"][aria-label="Payments waiting"]', (e) => e.getAttribute('aria-checked'))
  const first = await waiting()
  // Clicked in the page: on a phone the tab bar can lie over it until scrolled.
  await page.$eval('[role="switch"][aria-label="Payments waiting"]', (e) => e.click())
  await sleep(300)
  check('the payments-waiting reminder is on, and can be turned off', first === 'true' && (await waiting()) === 'false', `${first} ${await waiting()}`)

  // The profile photo: a wide picture comes back as a small square, and shows in the header.
  await clickText(page, 'button[aria-expanded]', /Profile/)
  await page.waitForSelector('input[aria-label="Profile photo"]')
  await page.evaluate(async () => {
    const c = Object.assign(document.createElement('canvas'), { width: 900, height: 500 })
    const g = c.getContext('2d')
    for (let i = 0; i < 4000; i++) {
      g.fillStyle = `hsl(${(i * 47) % 360} 80% 50%)`
      g.fillRect((i * 31) % 900, (i * 17) % 500, 24, 24)
    }
    const blob = await new Promise((r) => c.toBlob(r, 'image/png'))
    const dt = new DataTransfer()
    dt.items.add(new File([blob], 'me.png', { type: 'image/png' }))
    const input = document.querySelector('input[aria-label="Profile photo"]')
    input.files = dt.files
    input.dispatchEvent(new Event('change', { bubbles: true }))
  })
  await page.waitForFunction(() => document.querySelector('header img')?.naturalWidth > 0 && globalThis.__mockState.user_profiles[0].settings.photo, { timeout: 5000 })
  const photo = await page.evaluate(() => ({ w: document.querySelector('header img').naturalWidth, h: document.querySelector('header img').naturalHeight, len: globalThis.__mockState.user_profiles[0].settings.photo.length }))
  check('photo is a small square, saved with the settings', photo.w === photo.h && photo.len < 28_001, JSON.stringify(photo))
  await clickText(page, 'button', /^Remove$/)
  await sleep(300)
  check('photo can be removed', !(await page.$('header img')))

  await page.evaluate(() => { history.pushState({}, '', '/help'); dispatchEvent(new PopStateEvent('popstate')) })
  await page.waitForFunction(() => /Your first five minutes/.test(document.body.innerText), { timeout: 5000 })
  await sleep(400)
  const struck = await page.$$eval('p.line-through', (els) => els.map((e) => e.textContent))
  check('Help ticks categories and bank alerts when they are done', struck.some((s) => /categories yours/.test(s)) && struck.some((s) => /bank alerts/.test(s)), struck.join(', '))
  check('no errors in settings', !page.errors.length, page.errors.join(' | '))
  await ctx.close()
})

/* Swiping a row, and Home holding still ------------------------------------ */
await step('swipe a row', async () => {
  const { page, ctx } = await newPage({ mobile: true })
  await signIn(page)
  await page.goto(BASE + '/activity', { waitUntil: 'networkidle0' })
  const row = () =>
    page.evaluate(() => {
      const front = [...document.querySelectorAll('main .group.relative > [role=button]')].find((e) => e.getBoundingClientRect().top > 200)
      const r = front.getBoundingClientRect()
      return { x: Math.round(new DOMMatrix(getComputedStyle(front).transform).m41), y: r.top + r.height / 2, inert: front.previousElementSibling.inert }
    })
  const start = await row()
  check('hidden swipe buttons are out of reach of the keyboard', start.inert && start.x === 0)
  await swipe(page, [300, start.y], [260, start.y], { ms: 40 })
  const open = await row()
  check('a short flick opens the row', open.x === -132 && !open.inert, JSON.stringify(open))
  await swipe(page, [200, start.y], [240, start.y], { ms: 40 })
  check('and a flick back closes it', (await row()).x === 0, JSON.stringify(await row()))
  await swipe(page, [300, start.y], [260, start.y], { ms: 100, rest: 120 })
  check('a short pull that stops does not open it', (await row()).x === 0, JSON.stringify(await row()))
  check('no errors swiping', !page.errors.length, page.errors.join(' | '))
  await ctx.close()
})

await step('home holds still', async () => {
  const { page, ctx } = await newPage({ mobile: true })
  await signIn(page)
  await page.evaluateOnNewDocument(() => {
    globalThis.__moved = 0
    new PerformanceObserver((l) => l.getEntries().forEach((e) => (globalThis.__moved += e.value))).observe({ type: 'layout-shift', buffered: true })
  })
  await page.reload({ waitUntil: 'networkidle0' })
  await sleep(600)
  const moved = await page.evaluate(() => globalThis.__moved)
  check('Home does not jump while it loads', moved < 0.05, moved.toFixed(3))
  await ctx.close()
})

/* 4d. Insights text never collides, at phone widths and with large amounts ---------- */
await step('insights overlap', async () => {
  const { page, ctx } = await newPage({ mobile: true })
  await signIn(page)
  await page.evaluate(() => globalThis.__mockState.expenses.forEach((e) => (e.amount = Math.min(900000, e.amount * 37))))
  await page.evaluate(() => { history.pushState({}, '', '/insights'); dispatchEvent(new PopStateEvent('popstate')) })
  for (const width of [390, 360, 320]) {
    await page.setViewport({ width, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true })
    await sleep(500)
    for (const kind of ['Doughnut', 'Bars', 'Horizontal bars', 'Running total', 'Bubbles']) {
      await page.evaluate((k) => document.querySelector(`[role=radio][aria-label="${k}"]`).click(), kind)
      await sleep(120)
      const bad = await page.evaluate(() => {
        const out = []
        const hit = (a, b) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 2
        // Labels within one chart.
        for (const svg of document.querySelectorAll('main svg')) {
          const texts = [...svg.querySelectorAll('text')].map((t) => [t.textContent, t.getBoundingClientRect()])
          texts.forEach(([a, ra], i) => texts.slice(i + 1).forEach(([b, rb]) => hit(ra, rb) && !/^Budget/.test(a) && !/^Budget/.test(b) && out.push(`${a} / ${b}`)))
        }
        // Anything wider than the card it is in, except the sideways-scrolling rails.
        for (const card of document.querySelectorAll('main .card, main .passbook')) {
          const box = card.getBoundingClientRect()
          for (const el of card.querySelectorAll('*')) {
            if (el.closest('.rail') || el.closest('svg')) continue
            const r = el.getBoundingClientRect()
            if (r.width && (r.right > box.right + 1 || r.left < box.left - 1)) out.push(`outside its card: ${el.tagName} ${el.textContent.slice(0, 30)}`)
          }
        }
        return out
      })
      check(`Insights at ${width}px, ${kind}: nothing overlaps`, !bad.length, bad.slice(0, 4).join(' | '))
    }
  }
  await ctx.close()
})

/* 4e. The longest and strangest data the app accepts, and none at all, on a small phone */
for (const data of ['worst', 'one', 'empty']) {
  await step(`${data} data`, async () => {
    // Pinned to the last day of a month, where "1 days left" would show.
    const { page, ctx } = await newPage({ mobile: true, now: '2026-08-31T08:00:00Z' })
    await page.evaluateOnNewDocument((d) => sessionStorage.setItem('mock:data', d), data)
    await page.setViewport({ width: 320, height: 700, deviceScaleFactor: 2, isMobile: true, hasTouch: true })
    await signIn(page)
    for (const r of ROUTES) {
      await page.goto(BASE + r, { waitUntil: 'networkidle0' })
      await sleep(400)
      const bad = await page.evaluate(() => {
        const out = []
        if (document.documentElement.scrollWidth > screen.width + 1) out.push(`scrolls sideways: ${document.documentElement.scrollWidth}px`)
        const words = document.body.innerText
        const odd = words.match(/NaN|undefined|Infinity|\[object/) ?? words.match(/(?<![\d,.])1 (categories|expenses|payments|days|people|months)\b/)
        if (odd) out.push(`reads "${odd[0]}"`)
        for (const e of document.querySelectorAll('button, a[href]'))
          if (e.offsetParent && !(e.getAttribute('aria-label') || e.textContent.trim())) out.push(`unnamed ${e.tagName}: ${e.className.slice(0, 40)}`)
        // A label too tall for its button (.tap has an invisible touch area that would count).
        for (const b of document.querySelectorAll('button:not(.tap)')) if (b.offsetParent && b.scrollHeight > b.clientHeight + 2 && b.clientHeight < 60) out.push(`spills out of its button: ${b.textContent.slice(0, 30)}`)
        return out
      })
      check(`${r} holds up with ${data} data`, !bad.length, bad.slice(0, 4).join(' | '))
    }
    if (data === 'one') {
      await page.goto(BASE, { waitUntil: 'networkidle0' })
      const cut = await page.$$eval('main li p', (els) => els.filter((e) => /SWIGGY/.test(e.textContent) && e.scrollWidth > e.clientWidth + 1).length)
      check('a shop name is not cut off at 320px', !cut)
    }
    check(`no errors with ${data} data`, !page.errors.length, page.errors.slice(0, 3).join(' | '))
    await ctx.close()
  })
}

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
