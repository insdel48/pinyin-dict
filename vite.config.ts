import { defineConfig } from 'vite'
import { readFileSync, existsSync, readdirSync, writeFileSync, mkdirSync, copyFileSync } from 'node:fs'
import { createHash } from 'node:crypto'

const files: Record<string, string> = {}
if (!existsSync('public/data/dict.json')) {
  files['data/dict.json'] = 'tests/fixtures/dict.json'
  for (const f of readdirSync('tests/fixtures/syllables'))
    files['audio/syl/' + f] = 'tests/fixtures/syllables/' + f
  files['pics/lion.webp'] = 'tests/fixtures/lion.webp'
}
function list(dir: string) {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((f) => f.isFile())
    .map((f) => f.parentPath.slice(dir.length + 1) + (f.parentPath === dir ? '' : '/') + f.name)
}
const media = list('public').filter((f) => /^audio\/(word|exp)\//.test(f))
export default defineConfig({
  base: '/pinyin-dict/',
  resolve: {
    conditions: ['onnxruntime-web-use-extern-wasm', 'module', 'browser', 'development|production'],
    alias: process.env.VITEST
      ? []
      : [{ find: /^onnxruntime-web$/, replacement: 'onnxruntime-web/wasm' }],
  },
  worker: { format: 'es' },
  define: { __MEDIA__: JSON.stringify(media) },
  server: {
    headers: {
      'Cross-Origin-Embedder-Policy': 'require-corp',
      'Cross-Origin-Opener-Policy': 'same-origin',
    },
  },
  plugins: [
    {
      name: 'local-assets',
      configureServer(server) {
        server.middlewares.use((req, res, next) => {
          const file = files[req.url?.replace(/^\/pinyin-dict\//, '') ?? '']
          if (typeof file !== 'string') return next()
          res.setHeader(
            'Content-Type',
            file.endsWith('json')
              ? 'application/json'
              : file.endsWith('mp3')
                ? 'audio/mpeg'
                : 'image/webp',
          )
          res.end(readFileSync(file))
        })
      },
      writeBundle() {
        for (const [dest, file] of Object.entries(files)) {
          mkdirSync('dist/' + dest.split('/').slice(0, -1).join('/'), { recursive: true })
          copyFileSync(file, 'dist/' + dest)
        }
        const assets = list('dist')
          .filter((f) => f !== 'sw.js')
          .sort()
        const hash = createHash('sha256').update(readFileSync('sw.js'))
        for (const f of assets) hash.update(f).update(readFileSync('dist/' + f))
        writeFileSync(
          'dist/sw.js',
          'const version="pinyin-' +
            hash.digest('hex').slice(0, 16) +
            '",assets=' +
            JSON.stringify(assets) +
            ';\n' +
            readFileSync('sw.js', 'utf8'),
        )
      },
    },
  ],
})
