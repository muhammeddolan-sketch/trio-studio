import type { Channel, Handlers } from '../../main/ipc/handlers.ts'
import type { Schema } from '../../shared/schemas/schema.ts'
import type { AppEvent, Attachment } from '../../shared/types/domain.ts'

type Reply<T> = { ok: true; value: T } | { ok: false; error: string }
type Input<C extends Channel> = Handlers[C] extends { input: Schema<infer I> } ? I : never
type Args<C extends Channel> = [Input<C>] extends [undefined | void | null] ? [] : [input: Input<C>]
export type Output<C extends Channel> = Handlers[C] extends { run: (input: never) => infer R } ? Exclude<R, Promise<unknown>> : never

interface Bridge {
  call: (channel: string, input?: unknown) => Promise<Reply<unknown>>
  on: (listener: (event: AppEvent) => void) => () => void
  drop: (files: File[], projectId: string | null) => Promise<Reply<{ path: string | null; attachment: Attachment | null }[]>>
}
declare global { interface Window { trio: Bridge } }

const unwrap = <T,>(reply: Reply<T>) => {
  if (!reply.ok) throw new Error(reply.error)
  return reply.value
}

export async function call<C extends Channel>(channel: C, ...args: Args<C>): Promise<Output<C>> {
  return unwrap(await window.trio.call(channel, args[0]) as Reply<Output<C>>)
}
export const dropFiles = async (files: File[], projectId: string | null) => unwrap(await window.trio.drop(files, projectId))
export const onEvent = (listener: (event: AppEvent) => void) => window.trio.on(listener)
