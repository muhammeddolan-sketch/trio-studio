import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Git, git } from '../../src/main/integrations/git.ts'
import { updateWorkingTree } from '../../src/main/checkpoints/git.ts'
import { tempDir, writeFiles } from '../helpers.ts'

test('temiz depoda dal oluşturulur ve kaydedilmemiş değişiklikler korunur', async () => {
  const root = tempDir()
  await git(root, ['init', '-b', 'main'])
  await git(root, ['-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgsign=false', 'commit', '--allow-empty', '-m', 'ilk'])
  await updateWorkingTree(root, 'create', 'deneme')
  assert.equal((await Git.status(root)).branch, 'deneme')
  await updateWorkingTree(root, 'switch', 'main')
  assert.equal((await Git.status(root)).branch, 'main')
  await assert.rejects(updateWorkingTree(root, 'create', '--force'), /geçersiz/)
  writeFiles(root, { 'ornek.txt': 'çalışma' })
  await assert.rejects(updateWorkingTree(root, 'switch', 'deneme'), /temiz/)
})
