import type { Item, SearchContext, SearchResult, Preferences } from 'dupin'
import type { DupinSDK } from '../core/context.ts'
import { FrameworkError } from '../core/errors.ts'
import type { InferInput } from '../schema/index.ts'
import { parseArgs, type ArgSchema } from './parser.ts'
import { route } from './router.ts'
import { tokenize } from './tokenizer.ts'

export interface CommandSearchArgs<V> extends SearchContext {
  readonly values: V
  readonly query: string
  readonly rawQuery: string
  /** Command names from the root to this command. */
  readonly path: readonly string[]
  readonly prefs: Preferences
  readonly sdk: DupinSDK
}

export interface CommandSuggestArgs<V> extends Omit<CommandSearchArgs<V>, 'values'> {
  readonly missing: readonly string[]
  readonly partial: Partial<V>
}

type Rows = SearchResult | Item[]

export interface CommandOptions<S extends ArgSchema> {
  readonly name: string
  readonly description?: string
  readonly args?: S
  readonly commands?: readonly CommandDef<any>[]
  readonly search?: (args: CommandSearchArgs<InferInput<S>>) => Rows | Promise<Rows>
  readonly suggest?: (args: CommandSuggestArgs<InferInput<S>>) => Rows | Promise<Rows>
}

/** The parsing pipeline, carried by every command so only extensions that use commands bundle it. */
export const commandRuntime = { tokenize, route, parseArgs }

export interface CommandDef<S extends ArgSchema = ArgSchema> extends CommandOptions<S> {
  readonly args: S
  readonly runtime: typeof commandRuntime
}

const NAME = /^[^\s"'\\-][^\s"'\\]*$/u

export function defineCommand<const S extends ArgSchema = {}>(options: CommandOptions<S>): CommandDef<S> {
  if (!NAME.test(options.name)) {
    throw new FrameworkError('INVALID_ARGUMENT', `invalid command name "${options.name}"`, { id: options.name })
  }
  const names = new Set<string>()
  for (const sub of options.commands ?? []) {
    if (names.has(sub.name)) {
      throw new FrameworkError('INVALID_ARGUMENT', `duplicate subcommand "${sub.name}" in "${options.name}"`, {
        id: options.name,
      })
    }
    names.add(sub.name)
  }
  const shorts = new Set<string>()
  for (const [arg, spec] of Object.entries(options.args ?? {})) {
    if (spec.short === undefined) continue
    if (spec.short.length !== 1 || shorts.has(spec.short)) {
      throw new FrameworkError('INVALID_ARGUMENT', `invalid or duplicate short alias for "${arg}"`, {
        id: options.name,
      })
    }
    shorts.add(spec.short)
  }
  return { ...options, args: (options.args ?? {}) as S, runtime: commandRuntime }
}
