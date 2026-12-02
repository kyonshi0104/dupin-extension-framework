import type { ActionContext, ActionEffect, Actions, Events, Filters, Item, Items, Preferences, Search, SearchContext, SearchResult, View, ViewContext, Views } from 'dupin'
import type { ActionLike } from '../action/define.ts'
import { collectActions, type Registered } from '../action/registry.ts'
import type { CommandDef } from '../command/define.ts'
import type { DupinSDK } from '../core/context.ts'
import { FrameworkError } from '../core/errors.ts'
import { toItems } from '../core/rows.ts'
import { clipBytes } from '../core/utf8.ts'
import type { ExtensionDefinition, Rows } from '../core/extension.ts'
import { runMiddleware, type Middleware, type MiddlewareContext } from '../middleware/index.ts'
import type { Plugin } from '../plugin/index.ts'
import { row } from '../ui/index.ts'

export interface Adapter {
  readonly search?: Search
  readonly items?: Items
  readonly actions?: Actions
  readonly views?: Views
  readonly events?: Events
  readonly filters?: Filters
}

export interface AdapterOptions {
  /** `import * as host from 'dupin'`. Required for `ctx.sdk`, storage and preferences helpers. */
  readonly host?: DupinSDK
}

const noHost = new Proxy({} as DupinSDK, {
  get(_, key) {
    throw new FrameworkError('UNSUPPORTED_API', `host service "${String(key)}" is unavailable`, {
      hint: "pass `{ host }` (import * as host from 'dupin') to createAdapter",
    })
  },
})

const errorRows = (error: FrameworkError): Item[] => [
  row({ title: clipBytes(error.userMessage.replace(/\s+/g, ' '), 500), ...(error.details.hint && { subtitle: clipBytes(error.details.hint, 2000) }) }),
]

const commandRow = (path: readonly string[], c: CommandDef<any>): Item =>
  row({ title: [...path, c.name].join(' '), ...(c.description && { subtitle: c.description }) })

/** Convert a framework definition into the named exports Dupin's runtime expects. */
export function createAdapter(extension: ExtensionDefinition<any, any, any>, options: AdapterOptions = {}): Adapter {
  const sdk = options.host ?? noHost
  const plugins = (extension.plugins ?? []) as readonly Plugin<any>[]

  const middleware: Middleware[] = []
  const pluginActions: ActionLike[] = []
  for (const plugin of plugins) {
    plugin.setup?.({ use: (m) => middleware.push(m), addAction: (a) => pluginActions.push(a) })
  }
  middleware.push(...(extension.middleware ?? []))

  const extras = (prefs: Preferences, query: string): Record<string, unknown> =>
    Object.assign({}, ...plugins.map((p) => p.context?.({ query, prefs, sdk }) ?? {}))

  const wrap = <T>(kind: MiddlewareContext['kind'], name: string, query: string, prefs: Preferences, run: () => T | Promise<T>) =>
    middleware.length
      ? runMiddleware(middleware, { kind, name, query, prefs, sdk, vars: {} }, run)
      : Promise.resolve().then(run)

  const storageFor = () => (extension.storage ? extension.storage.use(sdk.storage) : undefined)

  const registered = collectActions([
    ...(extension.actions ?? []),
    ...pluginActions,
    ...(extension.forms ?? []).map<Registered>((f) => ({ name: f.submitName, invoke: (d, c, e) => f.submit(d, c, e) })),
  ])
  const viewTable = new Map<string, (ctx: ViewContext, env: { sdk: DupinSDK; prefs: Preferences }) => View | Promise<View>>()
  for (const v of [...(extension.views ?? []), ...(extension.forms ?? [])] as { name: string; render: (c: ViewContext, e: { sdk: DupinSDK; prefs: Preferences }) => View | Promise<View> }[]) {
    if (viewTable.has(v.name)) throw new FrameworkError('DUPLICATE_ACTION', `view "${v.name}" is registered twice`, { id: v.name })
    viewTable.set(v.name, (c, e) => v.render(c, e))
  }

  const commands = extension.commands ?? []

  async function dispatchSearch(rawQuery: string, ctx: SearchContext): Promise<Rows> {
    const query = rawQuery.trim()
    const base = { ...ctx, query, rawQuery, sdk }
    const free = async (): Promise<Rows> => {
      const rawPrefs = ((ctx as { preferences?: Preferences }).preferences ?? {}) as Preferences
      const args = {
        ...extras(rawPrefs, query),
        ...base,
        prefs: extension.preferences ? extension.preferences.parse(rawPrefs) : rawPrefs,
        storage: storageFor(),
      }
      return wrap('search', 'search', query, rawPrefs, () => extension.search!(args as never))
    }
    if (!commands.length) return extension.search ? free() : []

    const rawPrefs = ((ctx as { preferences?: Preferences }).preferences ?? {}) as Preferences
    const { tokenize, route, parseArgs } = commands[0]!.runtime
    const tokenized = tokenize(rawQuery)
    const r = route(commands, tokenized)
    switch (r.kind) {
      case 'empty': {
        const rows = commands.map((c) => commandRow([], c))
        return extension.search ? [...rows, ...toItems(await free())] : rows
      }
      case 'partial':
        return r.candidates.map((c) => commandRow(r.parent ? [r.parent.name] : [], c))
      case 'unknown':
        if (extension.search) return free()
        return [
          ...errorRows(new FrameworkError('COMMAND_NOT_FOUND', `Unknown command "${r.word}"`, { hint: 'try one of the commands below' })),
          ...commands.map((c) => commandRow([], c)),
        ]
      case 'found': {
        const { command, path, rest } = r
        const parsed = parseArgs(command.args, rest, tokenized.trailingSpace)
        const common = { ...extras(rawPrefs, query), ...base, path, prefs: rawPrefs }
        const name = path.join(' ')
        if (parsed.status === 'invalid') {
          return parsed.errors.map((e) =>
            row({ title: e.message, subtitle: `${name}${e.arg ? ` --${e.arg}` : ''}` }),
          )
        }
        const sub = command.commands ?? []
        if (parsed.status === 'incomplete') {
          if (sub.length && rest.length === 0) return sub.map((c) => commandRow(path, c))
          if (command.suggest) {
            return wrap('search', name, query, rawPrefs, () =>
              command.suggest!({ ...common, missing: parsed.missing, partial: parsed.partial } as never),
            )
          }
          return [row({ title: `${name} <${parsed.missing[0]}>`, ...(command.description && { subtitle: command.description }) })]
        }
        if (!command.search) return sub.map((c) => commandRow(path, c))
        return wrap('search', name, query, rawPrefs, () => command.search!({ ...common, values: parsed.values } as never))
      }
    }
  }

  const search: Search = async (rawQuery, ctx) => {
    try {
      return (await dispatchSearch(rawQuery, ctx)) as SearchResult
    } catch (error) {
      if (error instanceof FrameworkError) return errorRows(error)
      throw error
    }
  }

  const actions: Actions = {}
  for (const [name, handler] of registered) {
    actions[name] = async (data, ctx: ActionContext) => {
      const prefs = ctx.preferences
      try {
        const env = { ...extras(prefs, ctx.query), sdk, prefs }
        return (await wrap('action', name, ctx.query, prefs, () => handler.invoke(data, ctx, env))) as ActionEffect | void
      } catch (error) {
        if (error instanceof FrameworkError) return { type: 'toast', text: clipBytes(error.userMessage, 500) }
        throw error
      }
    }
  }

  const views: Views = {}
  for (const [name, render] of viewTable) {
    views[name] = async (ctx) => {
      try {
        const env = { ...extras(ctx.preferences, ctx.query), sdk, prefs: ctx.preferences }
        return (await wrap('view', name, ctx.query, ctx.preferences, () => render(ctx, env))) as View
      } catch (error) {
        if (error instanceof FrameworkError) return errorRows(error)
        throw error
      }
    }
  }

  const catalog = extension.catalog
  const items: Items | undefined = catalog
    ? (ctx) =>
        wrap('items', 'items', '', ctx.preferences, () =>
          catalog.load({ cursor: ctx.cursor, reason: ctx.reason, prefs: ctx.preferences, sdk }),
        ) as never
    : undefined

  const native = extension.native ?? {}
  const hasSearch = Boolean(extension.search) || commands.length > 0
  return {
    ...(hasSearch && { search }),
    ...((items || native.items) && { items: native.items ?? items }),
    ...((registered.size > 0 || native.actions) && { actions: { ...actions, ...native.actions } }),
    ...((viewTable.size > 0 || native.views) && { views: { ...views, ...native.views } }),
    ...(native.events && { events: native.events }),
    ...(native.filters && { filters: native.filters }),
  }
}
