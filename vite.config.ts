import { defineConfig, loadEnv, type Plugin, type ViteDevServer } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath, URL } from 'node:url'
import { resolveAppConfig, connectOrigins } from './scripts/app-config.mjs'

/**
 * Runs netlify/functions/*.mjs inside the Vite dev server at
 * /.netlify/functions/<name>, so `npm run dev` is the whole app with no
 * netlify-cli. Functions read their secrets from process.env, as on Netlify.
 */
function netlifyFunctions(): Plugin {
  const dir = fileURLToPath(new URL('./netlify/functions', import.meta.url))
  return {
    name: 'expense-netlify-functions',
    configureServer(server: ViteDevServer) {
      server.middlewares.use(async (req, res, next) => {
        const url = new URL(req.url ?? '/', `http://${req.headers.host}`)
        const m = /^\/\.netlify\/functions\/([a-z0-9-]+)$/.exec(url.pathname)
        if (!m) return next()
        const file = `${dir}/${m[1]}.mjs`
        if (!existsSync(file)) {
          res.statusCode = 404
          return res.end('{"error":"not_found"}')
        }
        try {
          const mod = await server.ssrLoadModule(file)
          const chunks: Buffer[] = []
          for await (const c of req) chunks.push(c as Buffer)
          const headers = new Headers()
          for (const [k, v] of Object.entries(req.headers)) if (typeof v === 'string') headers.set(k, v)
          const request = new Request(url, {
            method: req.method,
            headers,
            body: req.method === 'GET' || req.method === 'HEAD' ? undefined : Buffer.concat(chunks),
          })
          const response: Response = await mod.default(request, {})
          res.statusCode = response.status
          response.headers.forEach((v, k) => res.setHeader(k, v))
          res.end(Buffer.from(await response.arrayBuffer()))
        } catch (err) {
          console.error(err)
          res.statusCode = 500
          res.end(JSON.stringify({ error: 'dev_server_error' }))
        }
      })
    },
  }
}

/**
 * Production headers and the service worker's precache list, written after the
 * bundle exists:
 *  - dist/_headers gets the CSP, with connect-src narrowed to 'self' plus the
 *    Supabase origins this build was configured for (nothing else).
 *  - dist/sw.js gets the list of hashed files to precache and a build id, so
 *    every deploy replaces the old shell and the app opens offline at once.
 */
function productionArtifacts(origins: string[]): Plugin {
  let outDir = 'dist'
  let emitted: string[] = []
  return {
    name: 'expense-production-artifacts',
    apply: 'build',
    configResolved(c) {
      outDir = c.build.outDir
    },
    // Collect the emitted files here, but write in closeBundle: public/ (sw.js,
    // _headers) is only copied into the output once the bundle is written.
    generateBundle(_opts, bundle) {
      emitted = Object.keys(bundle)
    },
    closeBundle() {
      const files = emitted
        .filter((f) => /\.(js|css|woff2|svg|png|webmanifest)$/.test(f) && !f.endsWith('sw.js'))
        .map((f) => '/' + f)
      const precache = ['/', '/manifest.webmanifest', ...files.filter((f) => f.startsWith('/assets/'))]
      const swPath = `${outDir}/sw.js`
      if (existsSync(swPath)) {
        const build = Date.now().toString(36)
        const sw = readFileSync(swPath, 'utf8')
          .replace('self.__PRECACHE__', JSON.stringify(precache))
          .replace('__BUILD_ID__', build)
        writeFileSync(swPath, sw)
      }
      const headersPath = `${outDir}/_headers`
      if (existsSync(headersPath)) {
        const text = readFileSync(headersPath, 'utf8').replace('__CONNECT_SRC__', ["'self'", ...origins].join(' '))
        writeFileSync(headersPath, text)
      }
    },
  }
}

export default defineConfig(({ mode }) => {
  Object.assign(process.env, loadEnv(mode, process.cwd(), ''))
  const appConfig = resolveAppConfig(process.env)
  const e2e = mode === 'e2e'
  return {
    plugins: [react(), tailwindcss(), netlifyFunctions(), productionArtifacts(connectOrigins(appConfig))],
    define: {
      __APP_CONFIG__: JSON.stringify(appConfig),
      __APP_VERSION__: JSON.stringify(process.env.npm_package_version ?? '2.0.0'),
    },
    resolve: {
      alias: {
        '@': fileURLToPath(new URL('./src', import.meta.url)),
        // The browser suite swaps the real client for an in-memory fake, at build
        // time, so no test hook ever ships in the production bundle.
        ...(e2e ? { '@supabase/supabase-js': fileURLToPath(new URL('./tests/mock-supabase.ts', import.meta.url)) } : {}),
      },
    },
    server: { port: 5173 },
    build: { target: 'es2022', sourcemap: false, chunkSizeWarningLimit: 900 },
    test: { include: ['src/**/*.test.ts'] },
  }
})
