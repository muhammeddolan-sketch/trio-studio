import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readPlan, stripPlan } from '../../src/shared/plan.ts'

const list = (...items: string[]) => '```trio-liste\n' + items.map(i => `- ${i}`).join('\n') + '\n```'
const states = (...texts: string[]) => readPlan(texts).items.map(i => `${i.text}:${i.state}`).join(' ')

test('iş listesi işaretlerle ilerler', () => {
  assert.equal(states('Merhaba'), '', 'liste yoksa madde uydurulmaz')
  assert.equal(states('TRIO-ADIM: 1'), '')
  assert.equal(states(list('a', 'b')), 'a:todo b:todo')
  assert.equal(states(list('a', 'b') + '\nTRIO-ADIM: 2'), 'a:done b:now')
  assert.equal(states(list('a', 'b'), '**TRIO-ADIM: BİTTİ**'), 'a:done b:done')
  assert.equal(states(list('a', 'b') + '\nTRIO-ADIM: 9'), 'a:todo b:todo', 'olmayan madde yok sayılır')
  assert.equal(states(list('a', 'b') + '\nTRIO-ADIM: 2', list('c', 'd') + '\nTRIO-ADIM: 1'), 'a:done c:now d:todo', 'yeni liste bitmemişlerin yerine geçer')
})

test('işaretler okunan metinden ve yazılırken gizlenir', () => {
  assert.equal(stripPlan(`Başlıyorum\n\n${list('a')}\n\nTRIO-ADIM: 1\n\nOkudum`), 'Başlıyorum\n\nOkudum')
  assert.equal(stripPlan('Tamam\n```trio-liste\n- a'), 'Tamam')
  assert.equal(stripPlan('Tamam\nTRIO-ADIM'), 'Tamam')
  assert.equal(stripPlan('Kod:\n```js\nx\n```'), 'Kod:\n```js\nx\n```')
})
