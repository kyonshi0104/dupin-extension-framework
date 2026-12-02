import type { Action, ActionContext, ActionEffect, Json, Preferences, View, ViewContext } from 'dupin'
import { assertName, assertSize } from '../action/define.ts'
import type { DupinSDK } from '../core/context.ts'
import { parseInput, type InferInput, type InferPayload, type Schema } from '../schema/index.ts'

const STATE_LIMIT = 16384

export interface ViewArgs<I> {
  readonly input: I
  readonly ctx: ViewContext
  readonly prefs: Preferences
  readonly sdk: DupinSDK
}

export interface ViewOptions<S extends Schema> {
  readonly name: string
  readonly input?: S
  readonly render: (args: ViewArgs<InferInput<S>>) => View | Promise<View>
}

export interface ViewEnv {
  readonly sdk: DupinSDK
  readonly prefs: Preferences
}

export interface ViewDef<S extends Schema = Schema> {
  readonly name: string
  readonly schema: S
  /** A row action that opens this view with `input` as its page state. */
  push(input: InferPayload<S>, extra?: { title?: string; alternate?: boolean }): Action
  /** Alias of `push`. */
  open(input: InferPayload<S>, extra?: { title?: string; alternate?: boolean }): Action
  /** An effect that opens this view from inside an action handler. */
  effect(input: InferPayload<S>, extra?: { title?: string; toast?: string }): ActionEffect
  render(ctx: ViewContext, env: ViewEnv): View | Promise<View>
}

export function defineView<const S extends Schema = {}>(options: ViewOptions<S>): ViewDef<S> {
  assertName(options.name, 'view')
  const schema = (options.input ?? {}) as S
  const state = (input: unknown): Json => {
    const data = parseInput(schema, input, options.name) as Json
    assertSize(data, STATE_LIMIT, options.name)
    return data
  }
  const push: ViewDef<S>['push'] = (input, extra = {}) => ({
    title: extra.title ?? `Open ${options.name}`,
    push: { view: options.name, state: state(input) },
    ...(extra.alternate && { alternate: true }),
  })
  return {
    name: options.name,
    schema,
    push,
    open: push,
    effect: (input, extra = {}) => ({
      type: 'push',
      view: options.name,
      state: state(input),
      ...(extra.title && { title: extra.title }),
      ...(extra.toast && { toast: extra.toast }),
    }),
    render(ctx, env) {
      return options.render({ input: parseInput(schema, ctx.state, options.name), ctx, ...env })
    },
  }
}

export type { ActionContext }
