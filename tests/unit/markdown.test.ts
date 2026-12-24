import assert from 'node:assert/strict'
import { test } from 'node:test'
import { renderMarkdown } from '../../src/renderer/lib/markdown.ts'

test('model metnindeki HTML etiket olarak geçmez', () => {
  for (const text of ['<img src=x onerror=alert(1)>', 'a <script>alert(1)</script>', '```html\n<script>alert(1)</script>\n```', '`<b onclick=x>`', '# <iframe src=x>', '| a |\n|---|\n| <svg onload=x> |'])
    assert.doesNotMatch(renderMarkdown(text), /<(img|script|b |iframe|svg)/i, text)
})

test('yalnız http bağlantısı tıklanır', () => {
  assert.match(renderMarkdown('[a](https://ornek.com)'), /<a [^>]*href="https:\/\/ornek\.com"/)
  for (const url of ['javascript:alert(1)', 'JaVaScRiPt:alert(1)', 'file:///c:/x', 'data:text/html,x']) assert.doesNotMatch(renderMarkdown(`[a](${url})`), /href/i, url)
  assert.doesNotMatch(renderMarkdown('[a](https://x.com/"onclick="y)'), /"\s*onclick=/)
})
