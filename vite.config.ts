import { defineConfig } from 'vite'
import { copy } from './src/copy'
import { readFileSync, existsSync, readdirSync, writeFileSync, mkdirSync, copyFileSync } from 'node:fs'
import { createHash } from 'node:crypto'

const files: Record<string, string> = {}
if (!existsSync('public/data/dict.json')) {
  files['data/speech.bin']='tests/fixtures/speech.bin'
  files['data/dict.json'] = 'tests/fixtures/dict.json'
  for (const f of readdirSync('tests/fixtures/syllables'))
    files['audio/syl/' + f] = 'tests/fixtures/syllables/' + f
  if (existsSync('tests/fixtures/audio'))
    for (const f of list('tests/fixtures/audio'))
      files['audio/' + f.normalize()] = 'tests/fixtures/audio/' + f
  files['pics/lion.webp'] = 'tests/fixtures/lion.webp'
}
function list(dir: string) {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((f) => f.isFile())
    .map((f) => f.parentPath.slice(dir.length + 1) + (f.parentPath === dir ? '' : '/') + f.name)
}
const media = [
  ...new Set(
    [...list('public'), ...Object.keys(files)]
      .filter((f) => /^audio\/(syl|word)\/.+\.mp3$/.test(f))
      .map((f) => f.normalize()),
  ),
].sort()
if (!process.env.VITEST) {
  mkdirSync('public/data', { recursive: true })
  writeFileSync('public/data/audio.json', JSON.stringify(media) + '\n')
}
export default defineConfig({
  base: '/pinyin-dict/',
  define: {
    __VOICE_FILES__: JSON.stringify(Object.fromEntries(
      ['tts/voice.wasm','tts/trunk.gguf','tts/suqing.gguf'].map(path=>[
        path, createHash('sha256').update(readFileSync(files[path]??'public/'+path)).digest('hex')
      ])
    )),
  },
  resolve: {
    conditions: ['onnxruntime-web-use-extern-wasm', 'module', 'browser', 'development|production'],
    alias: process.env.VITEST
      ? []
      : [{ find: /^onnxruntime-web$/, replacement: 'onnxruntime-web/wasm' }],
  },
  worker: { format: 'es' },

  server: {
    headers: {
      'Cross-Origin-Embedder-Policy': 'require-corp',
      'Cross-Origin-Opener-Policy': 'same-origin',
    },
  },
  plugins: [
    {
      name: 'local-assets',
      transformIndexHtml: {
        order: 'pre',
        handler(html) {
          return html
            .replace('/* app-css */', readFileSync('src/style.css', 'utf8'))
            .replace(
              /{{(title|home|prompt|preparing|write)}}/g,
              (_, key: 'title' | 'home' | 'prompt' | 'preparing' | 'write') => copy[key],
            )
        },
      },
      configureServer(server) {
        server.middlewares.use((req, res, next) => {
          const file = files[decodeURI(req.url?.replace(/^\/pinyin-dict\//, '') ?? '').normalize()]
          if (typeof file !== 'string') return next()
          res.setHeader(
            'Content-Type',
            file.endsWith('json')
              ? 'application/json'
              : file.endsWith('mp3')
                ? 'audio/mpeg'
                : file.endsWith('bin')
                  ? 'application/octet-stream'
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
        const paths = list('dist')
          .filter((f) => f !== 'sw.js')
          .sort()
        const hash = createHash('sha256').update(readFileSync('sw.js'))
        const assets: Record<string, string> = {}
        for (const f of paths) {
          const digest = createHash('sha256')
            .update(readFileSync('dist/' + f))
            .digest('hex')
            .slice(0, 16)
          hash.update(f).update(digest)
          assets[f.normalize()] = digest
        }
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
