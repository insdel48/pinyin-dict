import { readFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
export const files = JSON.parse(readFileSync('src/asr/files.json', 'utf8'))
const dir = 'node_modules/.cache/model/'
mkdirSync(dir, { recursive: true })
for (const [name, { url, sha256 }] of Object.entries(files)) {
  const path = dir + name
  const valid = (b) => createHash('sha256').update(b).digest('hex') === sha256
  if (existsSync(path) && valid(readFileSync(path))) continue
  const data =
    name === 'engine.wasm'
      ? readFileSync('node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.wasm')
      : execFileSync('curl', ['-fsSL', url], { maxBuffer: 20000000 })
  if (!valid(data)) throw Error('SHA-256: ' + name)
  writeFileSync(path, data)
}
