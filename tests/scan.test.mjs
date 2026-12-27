// The scanner's chain of readers: one that hangs must not cost the others their turn.
//   node tests/scan.test.mjs
import assert from 'node:assert/strict'

Object.assign(process.env, {
  SUPABASE_URL: 'https://db.test', SUPABASE_ANON_KEY: 'anon',
  GEMINI_API_KEY: 'g', GROQ_API_KEY: 'q', SCAN_ATTEMPT_MS: '60', SCAN_TIME_BUDGET_MS: '2000',
})
for (const k of ['OPENAI_API_KEY', 'MISTRAL_API_KEY', 'OPENROUTER_API_KEY', 'ANTHROPIC_API_KEY', 'OCR_SPACE_API_KEY']) delete process.env[k]

const asked = []
const reply = (body, status = 200) => new Response(JSON.stringify(body), { status })
let groqAnswers = true
globalThis.fetch = async (url) => {
  url = String(url)
  if (url.includes('/auth/v1/user')) return reply({ id: 'u1' })
  if (/\/models(\?|$)/.test(url)) return reply({}, 500) // use the built-in model names
  asked.push(url.includes('groq') ? 'groq' : 'gemini')
  if (url.includes('groq') && groqAnswers)
    return reply({ choices: [{ message: { content: '{"rows":[{"name":"Onion 1 kg","qty":1,"price":42,"kind":"item"}]}' } }] })
  return new Promise(() => {})
}
const { default: scan } = await import('../netlify/functions/scan.mjs')
const ask = () => scan(new Request('https://app.test/scan', {
  method: 'POST', headers: { authorization: 'Bearer t' }, body: JSON.stringify({ images: [{ mime: 'image/png', data: 'AAAA' }] }),
}))

let res = await ask()
let body = await res.json()
assert.equal(res.status, 200, 'the second reader answers when the first hangs')
assert.match(body.by, /^Groq/)
assert.deepEqual(body.rows, [{ name: 'Onion 1 kg', qty: 1, totalPaise: 4200, kind: 'item' }])
assert.deepEqual(asked, ['gemini', 'groq'], 'a hung reader is asked once, not once per model')

groqAnswers = false
res = await ask()
body = await res.json()
assert.equal(res.status, 503)
assert.equal(body.fallback, true)
assert.ok(body.tried.some((t) => t.label === 'Gemini') && body.tried.some((t) => t.label === 'Groq'))

assert.equal((await scan(new Request('https://app.test/scan', { method: 'POST', body: '{}' }))).status, 401, 'signed-out callers are refused')
console.log('✅ All scan checks passed')
process.exit(0)
