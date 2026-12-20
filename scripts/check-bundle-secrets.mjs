#!/usr/bin/env node
// Fails the build if server-only code or secret names leaked into the browser bundle.
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const dir = fileURLToPath(new URL('../dist/assets/', import.meta.url))
// Server-only environment variables. Their *names* may appear in setup
// instructions shown to an admin; what must never appear is code that reads
// them, which would mean server code was bundled into the browser.
const SECRET_ENV = [
  'SUPABASE_SERVICE_ROLE_KEY', 'VAPID_PRIVATE_KEY', 'GEMINI_API_KEY', 'GROQ_API_KEY', 'MISTRAL_API_KEY',
  'OPENROUTER_API_KEY', 'OPENAI_API_KEY', 'ANTHROPIC_API_KEY', 'OCR_SPACE_API_KEY',
]
// Literal markers of key material or server/test-only code.
const FORBIDDEN = ['x-goog-api-key', 'mock-token', '__mockState']
const hits = []
for (const f of readdirSync(dir).filter((f) => f.endsWith('.js'))) {
  const text = readFileSync(join(dir, f), 'utf8')
  for (const word of FORBIDDEN) if (text.includes(word)) hits.push(`${f}: ${word}`)
  for (const name of SECRET_ENV) if (new RegExp(`env\\??\\.${name}|env\\[['"]${name}`).test(text)) hits.push(`${f}: reads ${name}`)
  if (/process\.env\b/.test(text)) hits.push(`${f}: process.env`)
  // Provider key shapes: OpenAI/Anthropic/Groq/Google.
  for (const m of text.match(/\b(sb_secret_[A-Za-z0-9_-]{10,}|sk-(ant-)?[A-Za-z0-9_-]{20,}|gsk_[A-Za-z0-9]{20,}|AIza[0-9A-Za-z_-]{30,})/g) ?? []) hits.push(`${f}: key-shaped string ${m.slice(0, 8)}…`)
  // A JWT whose payload says service_role.
  for (const jwt of text.match(/eyJ[\w-]+\.eyJ[\w-]+\.[\w-]+/g) ?? []) {
    try {
      if (/service_role/.test(Buffer.from(jwt.split('.')[1], 'base64url').toString())) hits.push(`${f}: service_role JWT`)
    } catch { /* not a JWT */ }
  }
}
if (hits.length) {
  console.error('\n✖ check-bundle-secrets: server-only names found in the client bundle:\n  ' + hits.join('\n  ') + '\n')
  process.exit(1)
}
console.log('✔ check-bundle-secrets: no server-only names or keys in the client bundle.')
