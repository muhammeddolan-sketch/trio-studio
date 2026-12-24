import { parentPort } from 'node:worker_threads'
import { IndexStore } from './store.ts'

export interface IndexJob {
  id: number
  file: string
  root: string
  excludes: string[]
  maxFileKb: number
}

parentPort!.on('message', async (job: IndexJob) => {
  let store: IndexStore | null = null
  try {
    store = new IndexStore(job.file)
    parentPort!.postMessage({ id: job.id, result: await store.update(job.root, job) })
  } catch (error) {
    parentPort!.postMessage({ id: job.id, error: (error as Error).message })
  } finally { store?.close() }
})
