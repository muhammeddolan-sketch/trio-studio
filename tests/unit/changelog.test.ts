import assert from 'node:assert/strict'
import fs from 'node:fs'
import { test } from 'node:test'
import { releases } from '../../src/renderer/features/changelog/releases.ts'

test('sürüm notlarının ilki uygulamanın sürümüdür', () => {
  const { version } = JSON.parse(fs.readFileSync(new URL('../../package.json', import.meta.url), 'utf8'))
  assert.equal(releases[0]!.version, version)
})
