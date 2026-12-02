import type { Action, ActionContext, ActionEffect } from 'dupin'
import { FrameworkError } from '../core/errors.ts'
import { parseInput, type InferInput, type InferPayload, type Schema } from '../schema/index.ts'

const NAME = /^[A-Za-z0-9_$]{1,64}$/

export interface ActionHandlerArgs<I> {
  readonly input: I
  readonly ctx: ActionContext
}

export interface ActionOptions<S extends Schema> {
  readonly name: string
  readonly title: string
  readonly input?: S
  readonly run: (args: ActionHandlerArgs<InferInput<S>>) => ActionEffect | void | Promise<ActionEffect | void>
}

export interface ActionDef<S extends Schema = Schema> {
  readonly name: string
  readonly title: string
  readonly schema: S
  /** Build the serializable row action that runs this handler with `payload`. */
  with(payload: InferPayload<S>, extra?: { title?: string; confirm?: string; alternate?: boolean }): Action
  /** Validate raw data and run the handler. */
  invoke(data: unknown, ctx: ActionContext): ReturnType<ActionOptions<S>['run']>
}

export function defineAction<const S extends Schema = {}>(options: ActionOptions<S>): ActionDef<S> {
  if (!NAME.test(options.name)) {
    throw new FrameworkError('INVALID_ARGUMENT', `action name "${options.name}" must match ${NAME}`, {
      id: options.name,
    })
  }
  const schema = (options.input ?? {}) as S
  return {
    name: options.name,
    title: options.title,
    schema,
    with(payload, extra = {}) {
      const data = parseInput(schema, payload, options.name)
      return { title: extra.title ?? options.title, run: options.name, data: data as never, ...extra }
    },
    invoke(data, ctx) {
      return options.run({ input: parseInput(schema, data, options.name), ctx })
    },
  }
}
