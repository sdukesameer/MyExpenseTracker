#!/usr/bin/env node
// Fails the build if the production CSP is missing from dist/ or has been loosened.
import { existsSync, readFileSync } from 'node:fs'

const file = new URL('../dist/_headers', import.meta.url)
const fail = (m) => (console.error(`\n✖ check-csp: ${m}\n`), process.exit(1))
if (!existsSync(file)) fail('dist/_headers is missing — production would ship without a CSP.')
const policy = readFileSync(file, 'utf8').match(/^\s*Content-Security-Policy:\s*(.+)$/m)?.[1] ?? ''
const directive = (name) => policy.match(new RegExp(`(?:^|;)\\s*${name}\\s+([^;]+)`))?.[1]?.trim()
if (directive('script-src') !== "'self'") fail(`script-src must be exactly 'self', found "${directive('script-src')}"`)
const connect = (directive('connect-src') ?? '').split(/\s+/)
if (connect[0] !== "'self'") fail(`connect-src must start with 'self', found "${directive('connect-src')}"`)
for (const src of connect.slice(1)) {
  if (!/^(https|wss):\/\/[a-z0-9.-]+$/i.test(src) || src.includes('*')) fail(`connect-src allows "${src}" — only exact https/wss Supabase origins are allowed`)
}
if (policy.includes('__CONNECT_SRC__')) fail('connect-src placeholder was not filled in')
for (const d of ['default-src', 'object-src', 'base-uri', 'frame-ancestors']) if (!directive(d)) fail(`missing ${d}`)
if (/unsafe-eval/.test(policy)) fail("'unsafe-eval' is not allowed")
console.log(`✔ check-csp: script-src 'self'; connect-src ${connect.join(' ')}`)
