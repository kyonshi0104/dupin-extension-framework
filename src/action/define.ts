import type { Action, ActionContext, ActionEffect, Json, Preferences } from 'dupin'
import type { DupinSDK } from '../core/context.ts'
import { FrameworkError } from '../core/errors.ts'
import { byteLength } from '../core/utf8.ts'
import { parseInput, type InferInput, type InferPayload, type Schema } from '../schema/index.ts'

const NAME = /^[A-Za-z0-9_$]{1,64}$/
const DATA_LIMIT = 4096

export interface ActionHandlerArgs<I> {
  readonly input: I
  readonly ctx: ActionContext
  readonly prefs: Preferences
  readonly sdk: DupinSDK
}

export type ActionResult = ActionEffect | void

export interface ActionOptions<S extends Schema> {
  readonly name: string
  readonly title: string
  readonly input?: S
  readonly run: (args: ActionHandlerArgs<InferInput<S>>) => ActionResult | Promise<ActionResult>
}

export interface ActionEnv {
  readonly sdk: DupinSDK
  readonly prefs: Preferences
}

export interface ActionDef<S extends Schema = Schema> {
  readonly name: string
  readonly title: string
  readonly schema: S
  /** Build the serializable row action that runs this handler with `payload`. */
  with(payload: InferPayload<S>, extra?: { title?: string; confirm?: string; alternate?: boolean }): Action
  /** Validate raw data and run the handler. */
  invoke(data: unknown, ctx: ActionContext, env: ActionEnv): ActionResult | Promise<ActionResult>
}

export function assertName(name: string, what: string): void {
  if (!NAME.test(name)) {
    throw new FrameworkError('INVALID_ARGUMENT', `${what} name "${name}" must match ${NAME}`, { id: name })
  }
}

export function assertSize(value: unknown, bytes: number, id: string): void {
  if (byteLength(JSON.stringify(value)) > bytes) {
    throw new FrameworkError('INVALID_PAYLOAD', `payload of "${id}" exceeds ${bytes} bytes`, { id })
  }
}

export function defineAction<const S extends Schema = {}>(options: ActionOptions<S>): ActionDef<S> {
  assertName(options.name, 'action')
  const schema = (options.input ?? {}) as S
  return {
    name: options.name,
    title: options.title,
    schema,
    with(payload, extra = {}) {
      const data = parseInput(schema, payload, options.name)
      assertSize(data, DATA_LIMIT, options.name)
      const empty = Object.keys(schema).length === 0
      return { title: extra.title ?? options.title, run: options.name, ...(empty ? {} : { data: data as Json }), ...extra }
    },
    invoke(data, ctx, env) {
      return options.run({ input: parseInput(schema, data, options.name), ctx, ...env })
    },
  }
}
