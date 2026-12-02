import type { ActionContext, ActionEffect, Field, Form, Json, Preferences, ViewContext } from 'dupin'
import { assertName, assertSize, type ActionResult } from '../action/define.ts'
import type { DupinSDK } from '../core/context.ts'
import { FrameworkError } from '../core/errors.ts'
import { parseInput, type InferInput, type InferPayload, type Schema } from '../schema/index.ts'
import type { ViewEnv } from './define.ts'

export type FormFieldSpec =
  | { readonly type: 'text' | 'textarea'; readonly title: string; readonly required?: boolean; readonly default?: string; readonly placeholder?: string }
  | { readonly type: 'checkbox'; readonly title: string; readonly default?: boolean }
  | {
      readonly type: 'select'
      readonly title: string
      readonly options: readonly { readonly value: string; readonly title: string }[]
      readonly default?: string
    }

export type FormFields = Readonly<Record<string, FormFieldSpec>>

type FieldValue<F> = F extends { type: 'checkbox' }
  ? boolean
  : F extends { type: 'select'; options: readonly { value: infer V }[] }
    ? V
    : string

export type FormValues<F extends FormFields> = { [K in keyof F]: FieldValue<F[K]> }

export interface FormSubmitArgs<V, I> {
  readonly values: V
  readonly input: I
  readonly ctx: ActionContext
  readonly prefs: Preferences
  readonly sdk: DupinSDK
}

export interface FormOptions<S extends Schema, F extends FormFields> {
  readonly name: string
  readonly title: string
  readonly submitTitle?: string
  readonly input?: S
  readonly fields: F
  /** Initial values, computed from the page input. */
  readonly defaults?: (args: { input: InferInput<S>; ctx: ViewContext; sdk: DupinSDK }) => Partial<FormValues<F>> | Promise<Partial<FormValues<F>>>
  readonly submit: (args: FormSubmitArgs<FormValues<F>, InferInput<S>>) => ActionResult | Promise<ActionResult>
}

export interface FormDef<S extends Schema = Schema> {
  readonly name: string
  /** The `actions` key the form's submit runs. */
  readonly submitName: string
  push(input: InferPayload<S>, extra?: { title?: string }): { title: string; push: { view: string; state: Json } }
  effect(input: InferPayload<S>): ActionEffect
  render(ctx: ViewContext, env: ViewEnv): Promise<Form>
  submit(data: unknown, ctx: ActionContext, env: ViewEnv): Promise<ActionResult>
}

const FIELD_ID = /^[A-Za-z0-9_-]{1,64}$/

export function defineForm<const S extends Schema = {}, const F extends FormFields = FormFields>(
  options: FormOptions<S, F>,
): FormDef<S> {
  assertName(options.name, 'form')
  const ids = Object.keys(options.fields)
  if (ids.length < 1 || ids.length > 16 || ids.some((id) => !FIELD_ID.test(id))) {
    throw new FrameworkError('INVALID_ARGUMENT', `form "${options.name}" needs 1-16 fields with ids matching ${FIELD_ID}`, { id: options.name })
  }
  const schema = (options.input ?? {}) as S
  const submitName = `${options.name}_submit`
  assertName(submitName, 'form submit action')
  const state = (input: unknown): Json => {
    const data = parseInput(schema, input, options.name) as Json
    assertSize(data, 16384, options.name)
    return data
  }
  return {
    name: options.name,
    submitName,
    push: (input, extra = {}) => ({
      title: extra.title ?? options.title,
      push: { view: options.name, state: state(input) },
    }),
    effect: (input) => ({ type: 'push', view: options.name, state: state(input), title: options.title }),
    async render(ctx, env) {
      const input = parseInput(schema, ctx.state, options.name)
      const initial = (await options.defaults?.({ input, ctx, sdk: env.sdk })) ?? {}
      const fields = ids.map((id) => {
        const spec = options.fields[id]!
        const override = (initial as Record<string, unknown>)[id]
        return { id, ...spec, ...(override !== undefined && { default: override }) } as Field
      })
      return {
        type: 'form',
        title: options.title,
        fields,
        submit: submitName,
        ...(options.submitTitle && { submitTitle: options.submitTitle }),
      }
    },
    async submit(data, ctx, env) {
      const raw = (data ?? {}) as Record<string, unknown>
      const errors: Record<string, string> = {}
      const values: Record<string, unknown> = {}
      for (const id of ids) {
        const spec = options.fields[id]!
        const value = raw[id]
        if (spec.type === 'checkbox') values[id] = value === true
        else if (typeof value !== 'string') errors[id] = 'Invalid value'
        else if (spec.type === 'select' && !spec.options.some((o) => o.value === value)) errors[id] = 'Choose one of the options'
        else if (spec.type !== 'select' && spec.required && value.trim() === '') errors[id] = 'Required'
        else values[id] = value
      }
      if (Object.keys(errors).length) return { type: 'fieldErrors', errors }
      return options.submit({
        values: values as FormValues<F>,
        input: parseInput(schema, ctx.state, options.name),
        ctx,
        ...env,
      })
    },
  }
}
