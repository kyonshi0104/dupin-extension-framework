import type { Action, ActionContext, ActionEffect, Json, Preferences } from 'dupin'
import type { DupinSDK } from '../core/context.ts'
import { FrameworkError } from '../core/errors.ts'
import { byteLength } from '../core/utf8.ts'
import { parseInput, type FieldSpec, type InferInput, type InferPayload, type Schema, type TypeOf } from '../schema/index.ts'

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

/** What every registered action offers the adapter. */
export interface ActionLike {
  readonly name: string
  readonly title: string
  invoke(data: unknown, ctx: ActionContext, env: ActionEnv): ActionResult | Promise<ActionResult>
}

export interface ScalarActionOptions<F extends FieldSpec> {
  readonly name: string
  readonly title: string
  /** The whole `data` is one value, not an object. */
  readonly scalar: F
  readonly run: (args: ActionHandlerArgs<TypeOf<F['type']>>) => ActionResult | Promise<ActionResult>
}

export interface ScalarActionDef<T> extends ActionLike {
  with(payload: T, extra?: { title?: string; confirm?: string; alternate?: boolean }): Action
}

export interface ActionDef<S extends Schema = Schema> extends ActionLike {
  readonly name: string
  readonly title: string
  readonly schema: S
  /** Build the serializable row action that runs this handler with `payload`. */
  with(payload: InferPayload<S>, extra?: { title?: string; confirm?: string; alternate?: boolean }): Action
  /** Validate raw data and run the handler. */
  invoke(data: unknown, ctx: ActionContext, env: ActionEnv): ActionResult | Promise<ActionResult>
}

type Extras = { title?: string | undefined; confirm?: string | undefined; alternate?: boolean | undefined }

/** Only the row-action options Dupin knows, and only when set, so `undefined` never overrides a default. */
const known = (extra: Extras) => ({
  ...(extra.confirm !== undefined && { confirm: extra.confirm }),
  ...(extra.alternate !== undefined && { alternate: extra.alternate }),
})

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

export function defineAction<const F extends FieldSpec>(options: ScalarActionOptions<F>): ScalarActionDef<TypeOf<F['type']>>
export function defineAction<const S extends Schema = {}>(options: ActionOptions<S>): ActionDef<S>
export function defineAction(options: ActionOptions<Schema> | ScalarActionOptions<FieldSpec>): never {
  assertName(options.name, 'action')
  const base = (extra: { title?: string | undefined }) => ({ title: extra.title ?? options.title, run: options.name })
  if ('scalar' in options) {
    const spec = options.scalar
    const check = (value: unknown) => {
      const wrapped = parseInput({ value: spec }, { value }, options.name) as { value: never }
      return wrapped.value
    }
    const def: ScalarActionDef<unknown> = {
      name: options.name,
      title: options.title,
      with(payload, extra = {}) {
        const data = check(payload) as Json
        assertSize(data, DATA_LIMIT, options.name)
        return { ...base(extra), data, ...known(extra) }
      },
      invoke: (data, ctx, env) => options.run({ input: check(data), ctx, ...env } as never),
    }
    return def as never
  }
  const schema = (options.input ?? {}) as Schema
  const def: ActionDef<Schema> = {
    name: options.name,
    title: options.title,
    schema,
    with(payload, extra = {}) {
      const data = parseInput(schema, payload, options.name)
      assertSize(data, DATA_LIMIT, options.name)
      const empty = Object.keys(schema).length === 0
      return { ...base(extra), ...(empty ? {} : { data: data as Json }), ...known(extra) }
    },
    invoke(data, ctx, env) {
      return options.run({ input: parseInput(schema, data, options.name), ctx, ...env })
    },
  }
  return def as never
}
