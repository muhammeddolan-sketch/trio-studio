import { Git, git } from '../integrations/git.ts'

export async function updateWorkingTree(root: string, operation: 'switch' | 'create' | 'pull', branch: string) {
  const state = await Git.status(root)
  if (!state.repo || state.merging || state.files.length) throw new Error('İşlem için temiz bir Git deposu gerekli.')
  const flags = ['-c', 'core.hooksPath=/dev/null', '-c', 'submodule.recurse=false']
  if (operation === 'pull') {
    if (!state.upstream || state.branch !== branch) throw new Error('İzlenen dalı kontrol et.')
    await git(root, [...flags, 'pull', '--ff-only', '--no-rebase', '--no-autostash', '--no-recurse-submodules'], { timeout: 120000 })
    return
  }
  if (!branch || branch.startsWith('-') || branch.includes('@{') || branch.includes('\0')) throw new Error('Dal adı geçersiz.')
  await git(root, ['check-ref-format', 'refs/heads/' + branch])
  if (operation === 'switch' && !(await Git.branches(root)).includes(branch)) throw new Error('Yerel dal bulunamadı.')
  await git(root, [...flags, 'checkout', '--no-guess', '--no-overwrite-ignore', ...(operation === 'create' ? ['-b'] : []), branch, '--'])
}
