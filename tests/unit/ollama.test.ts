import assert from 'node:assert/strict'
import { test } from 'node:test'
import { localAnswer, localModels } from '../../src/main/providers/ollama.ts'

test('Ollama yalnız yerel model listesinden seçim kabul eder', async t => {
  const requests: string[] = []
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    requests.push(url)
    assert.equal(init.redirect, 'error')
    if (url.endsWith('/tags')) return Response.json({ models: [{ name: 'yerel' }, { name: 'uzak', remote_host: 'sunucu' }, null] })
    return Response.json({ response: 'yanıt' })
  })
  assert.deepEqual(await localModels(), ['yerel'])
  await assert.rejects(localAnswer('uzak', 'soru'), /Yerel/)
  assert.equal(await localAnswer('yerel', 'soru'), 'yanıt')
  assert.deepEqual(requests.filter(url => url.endsWith('/generate')), ['http://127.0.0.1:11434/api/generate'])
})
