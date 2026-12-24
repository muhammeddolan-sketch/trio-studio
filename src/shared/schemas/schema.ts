export interface Schema<T> {
  parse(value: unknown, path?: string): T
}
export type Infer<S> = S extends Schema<infer T> ? T : never

const fail = (path: string, expected: string): never => {
  throw new Error(`Geçersiz girdi: ${path || 'değer'} (${expected})`)
}
const make = <T>(parse: (value: unknown, path: string) => T): Schema<T> => ({
  parse: (value, path = '') => parse(value, path)
})

type Shape = Record<string, Schema<unknown>>
type OptionalKeys<S extends Shape> = { [K in keyof S]: undefined extends Infer<S[K]> ? K : never }[keyof S]
type ObjectOf<S extends Shape> =
  { [K in Exclude<keyof S, OptionalKeys<S>>]: Infer<S[K]> } & { [K in OptionalKeys<S>]?: Infer<S[K]> }

export const s = {
  string: (max = 1000, min = 0) => make((v, p) =>
    typeof v === 'string' && v.length >= min && v.length <= max ? v : fail(p, `${min}–${max} karakter metin`)),
  id: () => make((v, p) => (typeof v === 'string' && /^[\w-]{1,64}$/.test(v) ? v : fail(p, 'kimlik'))),
  number: (min = -Infinity, max = Infinity) => make((v, p) =>
    typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max ? v : fail(p, `${min}–${max} sayı`)),
  int: (min = 0, max = Number.MAX_SAFE_INTEGER) => make((v, p) =>
    Number.isInteger(v) && (v as number) >= min && (v as number) <= max ? (v as number) : fail(p, `${min}–${max} tam sayı`)),
  boolean: () => make((v, p) => (typeof v === 'boolean' ? v : fail(p, 'evet/hayır'))),
  oneOf: <const T extends readonly (string | number)[]>(...options: T) => make((v, p): T[number] =>
    options.includes(v as T[number]) ? (v as T[number]) : fail(p, options.join(' | '))),
  array: <T>(item: Schema<T>, max = 1000) => make((v, p): T[] =>
    Array.isArray(v) && v.length <= max ? v.map((x, i) => item.parse(x, `${p}[${i}]`)) : fail(p, `en çok ${max} öğe`)),
  optional: <T>(inner: Schema<T>) => make((v, p): T | undefined => (v === undefined ? undefined : inner.parse(v, p))),
  nullable: <T>(inner: Schema<T>) => make((v, p): T | null => (v === null ? null : inner.parse(v, p))),
  object: <S extends Shape>(shape: S) => make((v, p): ObjectOf<S> => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) return fail(p, 'nesne')
    const extra = Object.keys(v).find(k => !Object.hasOwn(shape, k))
    if (extra) return fail(p ? `${p}.${extra}` : extra, 'beklenmeyen alan')
    const out: Record<string, unknown> = {}
    for (const [key, schema] of Object.entries(shape)) {
      const value = schema.parse((v as Record<string, unknown>)[key], p ? `${p}.${key}` : key)
      if (value !== undefined) out[key] = value
    }
    return out as ObjectOf<S>
  }),
  none: () => make((v, p): void => { if (v !== undefined && v !== null) fail(p, 'boş') })
}
