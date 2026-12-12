import { it, expect, vi } from 'vitest'
import { download } from '../src/asr/download'
it('只缓存通过校验的数据，离线复用', async () => {
  const request = vi.fn(async () => new Response('abc'))
  const cache = { match: vi.fn(), put: vi.fn() }
  const asset = { url: 'https://example.org/model', sha256: 'bad' }
  await expect(download(asset, cache, vi.fn(), request)).rejects.toThrow('SHA-256')
  expect(cache.put).not.toHaveBeenCalled()
  asset.sha256 = 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'
  const data = await download(asset, cache, vi.fn(), request)
  cache.match.mockResolvedValue(cache.put.mock.calls[0][1])
  expect(await download(asset, cache, vi.fn(), request)).toEqual(data)
  expect(request).toHaveBeenCalledTimes(2)
})
