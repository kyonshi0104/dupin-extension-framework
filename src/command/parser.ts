import type { FrameworkErrorCode } from '../core/errors.ts'
import type { FieldType, InferInput, TypeOf } from '../schema/index.ts'
import type { Token } from './tokenizer.ts'

export interface ArgSpecOf<T extends FieldType> {
  readonly type: T
  readonly required?: boolean
  readonly default?: TypeOf<T>
  readonly description?: string
  /** Fill from a bare word in declaration order. */
  readonly positional?: boolean
  /** Collect every remaining positional word, joined by single spaces. */
  readonly rest?: boolean
  /** One-letter alias, used as `-l`. */
  readonly short?: string
  /** Return a message to reject the value. */
  readonly validate?: (value: TypeOf<T>) => string | void
}

export type ArgSpec = { [T in FieldType]: ArgSpecOf<T> }[FieldType]

export type ArgSchema = Readonly<Record<string, ArgSpec>>

export interface ValidationError {
  readonly code: FrameworkErrorCode
  readonly arg?: string
  readonly message: string
}

export type ParseResult<T> =
  | { status: 'valid'; values: T }
  | { status: 'incomplete'; partial: Partial<T>; missing: string[] }
  | { status: 'invalid'; errors: ValidationError[] }

type Raw = Record<string, unknown>

function coerce(name: string, spec: ArgSpec, text: string): { value?: unknown; error?: ValidationError } {
  let value: unknown = text
  if (spec.type === 'number') {
    value = text.trim() === '' ? Number.NaN : Number(text)
    if (!Number.isFinite(value as number)) {
      return { error: { code: 'INVALID_ARGUMENT', arg: name, message: `"${name}" must be a number` } }
    }
  } else if (spec.type === 'boolean') {
    if (/^(true|yes|on|1)$/iu.test(text)) value = true
    else if (/^(false|no|off|0)$/iu.test(text)) value = false
    else return { error: { code: 'INVALID_ARGUMENT', arg: name, message: `"${name}" must be true or false` } }
  }
  const message = (spec.validate as ((v: unknown) => string | void) | undefined)?.(value)
  if (message) return { error: { code: 'INVALID_ARGUMENT', arg: name, message } }
  return { value }
}

/**
 * Parse the words after a command name. Unfinished input is `incomplete`, never an error:
 * a missing required argument, an option still waiting for its value, or an option name that
 * is a prefix of a real one.
 */
export function parseArgs<const S extends ArgSchema>(
  schema: S,
  tokens: readonly Token[],
  trailingSpace = true,
): ParseResult<InferInput<S>> {
  const entries = Object.entries(schema)
  const positionals = entries.filter(([, s]) => s.positional)
  const shorts = new Map(entries.filter(([, s]) => s.short).map(([n, s]) => [s.short!, n]))
  const values: Raw = {}
  const errors: ValidationError[] = []
  const restWords: string[] = []
  let restName: string | undefined
  let positionalIndex = 0
  let waitingFor: string | undefined
  let optionsEnded = false

  const assign = (name: string, text: string) => {
    const spec = schema[name]!
    const result = coerce(name, spec, text)
    if (result.error) errors.push(result.error)
    else values[name] = result.value
  }

  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i]!
    const isLast = i === tokens.length - 1
    const word = token.value
    if (!optionsEnded && !token.quoted && word === '--') {
      optionsEnded = true
      continue
    }
    if (!optionsEnded && !token.quoted && /^--?[^\d\s-]/u.test(word)) {
      const long = word.startsWith('--')
      const [rawName, inline] = splitOnce(long ? word.slice(2) : word.slice(1), '=')
      const name = long ? rawName : shorts.get(rawName)
      const spec = name === undefined ? undefined : schema[name]
      if (!name || !spec) {
        const typing = isLast && !trailingSpace && inline === undefined
        const known = long && entries.some(([n]) => n.startsWith(rawName))
        if (typing && (known || rawName === '')) {
          waitingFor = long ? entries.find(([n]) => n.startsWith(rawName))![0] : undefined
          continue
        }
        errors.push({ code: 'INVALID_ARGUMENT', message: `unknown option "${word}"` })
        continue
      }
      if (spec.type === 'boolean' && inline === undefined) {
        values[name] = true
      } else if (inline !== undefined) {
        assign(name, inline)
      } else {
        const next = tokens[i + 1]
        if (next) {
          assign(name, next.value)
          i++
        } else waitingFor = name
      }
      continue
    }
    const target = positionals[positionalIndex]
    if (!target) {
      errors.push({ code: 'INVALID_ARGUMENT', message: `unexpected argument "${word}"` })
      continue
    }
    const [name, spec] = target
    if (spec.rest) {
      restName = name
      restWords.push(word)
    } else {
      assign(name, word)
      positionalIndex++
    }
  }
  if (restName !== undefined) assign(restName, restWords.join(' '))

  if (errors.length) return { status: 'invalid', errors }

  const missing: string[] = []
  if (waitingFor !== undefined) missing.push(waitingFor)
  for (const [name, spec] of entries) {
    if (values[name] !== undefined || name === waitingFor) continue
    if (spec.default !== undefined) values[name] = spec.default
    else if (spec.required) missing.push(name)
  }
  if (missing.length) return { status: 'incomplete', partial: values as Partial<InferInput<S>>, missing }
  return { status: 'valid', values: values as InferInput<S> }
}

function splitOnce(text: string, sep: string): [string, string | undefined] {
  const at = text.indexOf(sep)
  return at < 0 ? [text, undefined] : [text.slice(0, at), text.slice(at + 1)]
}
