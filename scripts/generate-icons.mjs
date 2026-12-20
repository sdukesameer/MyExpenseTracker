#!/usr/bin/env node
// Renders public/icon.svg into the PNG icons the manifest and iOS need.
// Uses the local Chrome through puppeteer-core (a dev dependency). Re-run after
// changing the SVG:  node scripts/generate-icons.mjs
import puppeteer from 'puppeteer-core'
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const svg = readFileSync(`${root}public/icon.svg`, 'utf8')
const chrome = process.env.CHROME_PATH ?? ['C:/Program Files/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find(existsSync)

// [file, size, maskable] — maskable icons keep the mark inside the 80% safe zone.
const OUT = [
  ['android-chrome-192x192.png', 192, false],
  ['android-chrome-512x512.png', 512, false],
  ['maskable-512x512.png', 512, true],
  ['apple-touch-icon.png', 180, true],
  ['apple-touch-icon-152x152.png', 152, true],
  ['apple-touch-icon-120x120.png', 120, true],
  ['apple-touch-icon-76x76.png', 76, true],
  ['favicon-32x32.png', 32, false],
  ['favicon-16x16.png', 16, false],
]

const browser = await puppeteer.launch({ executablePath: chrome, headless: true })
const page = await browser.newPage()
for (const [file, size, maskable] of OUT) {
  await page.setViewport({ width: size, height: size, deviceScaleFactor: 1 })
  const inner = maskable ? svg.replace('rx="18"', 'rx="0"').replace('rx="18"', 'rx="0"') : svg
  await page.setContent(
    `<html><body style="margin:0;background:transparent">${
      maskable
        ? `<div style="width:${size}px;height:${size}px;background:linear-gradient(135deg,#7c6cff,#c056ff)">${inner.replace('<svg', `<svg width="${size}" height="${size}"`)}</div>`
        : inner.replace('<svg', `<svg width="${size}" height="${size}"`)
    }</body></html>`,
  )
  await page.screenshot({ path: `${root}public/icons/${file}`, omitBackground: !maskable, clip: { x: 0, y: 0, width: size, height: size } })
  console.log('wrote', file)
}
await browser.close()

// favicon.ico: an ICO header wrapping the 32px PNG (every current browser reads PNG-in-ICO).
const { writeFileSync } = await import('node:fs')
const png = readFileSync(`${root}public/icons/favicon-32x32.png`)
const head = Buffer.alloc(22)
head.writeUInt16LE(1, 2)
head.writeUInt16LE(1, 4)
head[6] = 32
head[7] = 32
head.writeUInt16LE(1, 10)
head.writeUInt16LE(32, 12)
head.writeUInt32LE(png.length, 14)
head.writeUInt32LE(22, 18)
writeFileSync(`${root}public/icons/favicon.ico`, Buffer.concat([head, png]))
console.log('wrote favicon.ico')
