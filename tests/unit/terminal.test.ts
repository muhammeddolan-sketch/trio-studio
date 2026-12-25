import assert from 'node:assert/strict'
import { test } from 'node:test'
import { atPrompt, prepareCommand } from '../../src/main/integrations/terminal.ts'

const ps = 'powershell.exe'

test('kod bloğu satır satır, uygun kabuğa çevrilir', () => {
  assert.deepEqual(prepareCommand('powershell', 'npm install\r\nnpm test\n', ps), { shell: ps, input: 'npm install\rnpm test\r' })
  assert.deepEqual(prepareCommand('powershell', 'dir', 'cmd.exe'), { shell: ps, input: 'dir\r' })
  assert.deepEqual(prepareCommand('powershell', 'dir', 'pwsh.exe'), { shell: 'pwsh.exe', input: 'dir\r' })
  assert.deepEqual(prepareCommand('cmd', 'dir', ps), { shell: 'cmd.exe', input: 'dir\r' })
  assert.deepEqual(prepareCommand('bash', 'npm test', ps), { shell: ps, input: 'npm test\r' })
})

test('Windows PowerShell\'in bilmediği yazım dönüştürülür', () => {
  assert.deepEqual(prepareCommand('bash', '# önce kur\nnpm i && npm test', ps), { shell: 'cmd.exe', input: 'npm i && npm test\r' })
  assert.equal(prepareCommand('bash', 'npm i && npm test', 'pwsh.exe').shell, 'pwsh.exe')
  assert.equal(prepareCommand('sh', 'docker run \\\n  --rm \\\n  alpine', ps).input, 'docker run --rm alpine\r')
  assert.equal(prepareCommand('powershell', 'if (1) {\n\tdir\n}', ps).input, 'if (1) {\r  dir\r}\r')
})

test('oturum dökümünde yalnız komut satırları çalışır', () => {
  assert.equal(prepareCommand('console', '$ npm test\n> 12 geçti\n$ npm run build', ps).input, 'npm test\rnpm run build\r')
  assert.equal(prepareCommand('powershell', 'PS C:\\proje> dir', ps).input, 'dir\r')
  assert.equal(prepareCommand('powershell', '$x = 1\n$x', ps).input, '$x = 1\r$x\r', 'değişken istem sanılmaz')
  assert.equal(prepareCommand('cmd', 'C:\\arac\\a.exe > cikti.txt', ps).input, 'C:\\arac\\a.exe > cikti.txt\r', 'yönlendirme istem sanılmaz')
})

test('boş blok ve görünmeyen karakter çalıştırılmaz', () => {
  assert.throws(() => prepareCommand('cmd', '\n# yalnız açıklama\n', ps), /çalıştırılacak komut yok/)
  assert.throws(() => prepareCommand('bash', 'echo a\x1b[2J', ps), /denetim karakteri/)
})

test('terminal yalnız proje klasöründe ve boştayken yeniden kullanılır', () => {
  const cwd = 'C:\\İşler\\Deneme Projesi'
  for (const output of [
    `PS ${cwd}> `, `${cwd}>`, `(base) PS ${cwd}> `, `\x1b[2J\x1b[m\x1b[HPS ${cwd}> \x1b]0;Windows PowerShell\x07\x1b[?25h`,
    `bitti\r\n\r\nPS ${cwd}> `, `bitti\x1b[5;1HPS ${cwd}> \x1b[5;40H`,
    // Dar panelde istem sözcük ortasından veya boşluktan bölünür.
    'bitti\r\nPS C:\\İşler\\Den\r\neme Projesi> ', '(base) PS C:\\İşler\\Deneme\r\nProjesi> ', 'PS C:\\İş\r\nler\\Deneme\x1b[K\r\n Projesi>'
  ]) assert.ok(atPrompt(output, cwd), JSON.stringify(output))
  for (const output of ['', 'Projesi> ', 'PS C:\\Başka\\Deneme\r\nProjesi> ', 'PS C:\\İşler\\Deneme\r\nProjesi> npm run dev',`PS ${cwd}> npm run dev`, `PS ${cwd}\\src> `, `PS ${cwd}> \r\nSunucu hazır\r\n`, `cd ${cwd}>`]) assert.ok(!atPrompt(output, cwd), JSON.stringify(output))
})
