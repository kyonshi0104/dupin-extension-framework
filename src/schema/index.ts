import { FrameworkError } from '../core/errors.ts'

export type FieldType = 'string' | 'number' | 'boolean'

export interface FieldSpec<T extends FieldType = FieldType> {
  readonly type: T
  readonly required?: boolean
  readonly default?: TypeOf<T>
}

export type Schema = Readonly<Record<string, FieldSpec>>

type TypeOf<T extends FieldType> = T extends 'string' ? string : T extends 'number' ? number : boolean

type Present<F extends FieldSpec> = F extends { required: true } | { default: TypeOf<F['type']> } ? true : false

export type InferInput<S extends Schema> = {
  [K in keyof S as Present<S[K]> extends true ? K : never]: TypeOf<S[K]['type']>
} & {
  [K in keyof S as Present<S[K]> extends true ? never : K]?: TypeOf<S[K]['type']>
}

/** What callers pass: only `required` fields without a default are mandatory. */
export type InferPayload<S extends Schema> = {
  [K in keyof S as S[K] extends { required: true } ? (S[K] extends { default: unknown } ? never : K) : never]: TypeOf<S[K]['type']>
} & {
  [K in keyof S as S[K] extends { required: true } ? (S[K] extends { default: unknown } ? K : never) : K]?: TypeOf<S[K]['type']>
}

export function parseInput<const S extends Schema>(schema: S, raw: unknown, id: string): InferInput<S> {
  const data = raw === null || raw === undefined ? {} : raw
  if (typeof data !== 'object' || Array.isArray(data)) {
    throw new FrameworkError('INVALID_PAYLOAD', `payload of "${id}" must be an object`, { id })
  }
  const source = data as Record<string, unknown>
  const out: Record<string, unknown> = {}
  for (const key of Object.keys(source)) {
    if (!(key in schema)) {
      throw new FrameworkError('INVALID_PAYLOAD', `unknown field "${key}" in payload of "${id}"`, { id })
    }
  }
  for (const [key, spec] of Object.entries(schema)) {
    let value = source[key]
    if (value === undefined || value === null) {
      if (spec.default !== undefined) value = spec.default
      else if (spec.required) {
        throw new FrameworkError('MISSING_ARGUMENT', `"${key}" is required for "${id}"`, { id })
      } else continue
    }
    if (typeof value !== spec.type || (spec.type === 'number' && !Number.isFinite(value))) {
      throw new FrameworkError('INVALID_PAYLOAD', `"${key}" of "${id}" must be ${spec.type}`, { id })
    }
    out[key] = value
  }
  return out as InferInput<S>
}
