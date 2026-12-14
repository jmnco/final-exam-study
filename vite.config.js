import { cpSync, createReadStream, existsSync, statSync } from 'node:fs'
import { join, resolve, sep } from 'node:path'
import { defineConfig } from 'vite'

const dataRoot = resolve('data')

function fileFromRel(rel) {
  if (!rel || rel.includes('..')) return null
  const full = resolve(dataRoot, rel)
  const root = dataRoot.endsWith(sep) ? dataRoot : dataRoot + sep
  if (full !== dataRoot && !full.startsWith(root)) return null
  if (!existsSync(full) || !statSync(full).isFile()) return null
  return full
}

function relFromUrl(url) {
  const path = decodeURIComponent((url || '').split('?')[0])
  const match = path.match(/(?:^|\/)data\/(.+\.json)$/)
  return match ? match[1] : null
}

function dataPlugin() {
  return {
    name: 'class-data',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const file = fileFromRel(relFromUrl(req.url))
        if (!file) return next()
        res.setHeader('Content-Type', 'application/json; charset=utf-8')
        res.setHeader('Cache-Control', 'no-cache')
        createReadStream(file).pipe(res)
      })
    },
    closeBundle() {
      cpSync(dataRoot, resolve('dist/data'), { recursive: true })
    },
  }
}

export default defineConfig({
  base: '/final-exam-study/',
  plugins: [dataPlugin()],
  server: { port: 5173, strictPort: true },
  preview: { port: 4173, strictPort: true },
  build: { outDir: 'dist', emptyOutDir: true, target: 'es2022' },
})
