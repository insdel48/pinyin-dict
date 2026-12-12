type Asset = { url: string; sha256: string }
export async function download(
  asset: Asset,
  cache: Pick<Cache, 'match' | 'put'>,
  progress: (n: number, network: boolean) => void,
  request = fetch,
) {
  const key = asset.url + '?sha256=' + asset.sha256
  const hit = await cache.match(key)
  if (hit) {
    const bytes = await hit.arrayBuffer()
    progress(bytes.byteLength, false)
    return bytes
  }
  progress(0, true)
  const response = await request(asset.url, { cache: 'no-store' })
  if (!response.ok || !response.body) throw Error(asset.url)
  const reader = response.body.getReader(),
    chunks: Uint8Array<ArrayBuffer>[] = []
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    chunks.push(value)
    size += value.length
    progress(size, true)
  }
  const bytes = await new Blob(chunks).arrayBuffer()
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
  if (Array.from(digest, (n) => n.toString(16).padStart(2, '0')).join('') !== asset.sha256)
    throw Error('SHA-256: ' + asset.url)
  await cache.put(key, new Response(bytes))
  return bytes
}
