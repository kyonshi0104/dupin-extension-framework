import type { ActionEffect, Item, ItemsResult, Json, Preferences, SearchResult, View } from 'dupin'
import type { ActionDef } from '../action/define.ts'
import { createAdapter, type Adapter } from '../adapter/index.ts'
import type { ExtensionDefinition } from '../core/extension.ts'
import { toItems } from '../core/rows.ts'
import type { InferPayload, Schema } from '../schema/index.ts'
import type { ViewDef } from '../view/define.ts'
import type { FormDef } from '../view/form.ts'
import { createMockHost, type MockHost, type MockHostOptions } from './host.ts'

export { createMockHost, MockDupinError } from './host.ts'
export type { MockHost, MockHostOptions, HttpReply } from './host.ts'

export interface TestClientOptions extends MockHostOptions {
  readonly preferences?: Preferences
  readonly limit?: number
}

export interface TestClient {
  readonly adapter: Adapter
  readonly host: MockHost
  /** Rows of an answer, sections flattened. */
  search(query: string): Promise<Item[]>
  /** The answer exactly as the extension returned it. */
  searchRaw(query: string): Promise<SearchResult>
  /** Run an action with a validated, JSON round-tripped payload. */
  action<S extends Schema>(def: ActionDef<S>, payload: InferPayload<S>): Promise<ActionEffect | void>
  /** Run an action by its `run` name with raw data. */
  run(name: string, data: Json, ctx?: { query?: string; state?: Json }): Promise<ActionEffect | void>
  view<S extends Schema>(def: ViewDef<S> | FormDef<S>, state?: Json, query?: string): Promise<View>
  submit(form: FormDef<any>, values: Record<string, Json>, state?: Json): Promise<ActionEffect | void>
  items(reason?: 'load' | 'more' | 'expired' | 'invalidated', cursor?: string | null): Promise<ItemsResult>
}

const roundTrip = <T>(value: T): T => JSON.parse(JSON.stringify(value))

/** Exercise an extension without Dupin: search, actions, views and forms against a mock host. */
export function createTestClient(extension: ExtensionDefinition<any, any, any>, options: TestClientOptions = {}): TestClient {
  const host = createMockHost(options)
  const adapter = createAdapter(extension, { host: host.sdk })
  const preferences = options.preferences ?? {}
  const actionCtx = (query = '', state: Json = null) => ({ query, state, preferences })
  const need = <T>(value: T | undefined, what: string): T => {
    if (value === undefined) throw new Error(`extension exports no ${what}`)
    return value
  }
  const searchRaw = async (query: string) =>
    need(adapter.search, 'search')(query, { limit: options.limit ?? 50, preferences } as never)
  const run: TestClient['run'] = async (name, data, ctx = {}) => {
    const handler = need(adapter.actions, 'actions')[name]
    if (!handler) throw new Error(`no action named "${name}"`)
    return handler(roundTrip(data), actionCtx(ctx.query, ctx.state))
  }
  return {
    adapter,
    host,
    searchRaw,
    search: async (query) => toItems(await searchRaw(query)),
    run,
    action: (def, payload) => run(def.name, (def.with(payload) as { data: Json }).data),
    async view(def, state = null, query = '') {
      const render = need(adapter.views, 'views')[def.name]
      if (!render) throw new Error(`no view named "${def.name}"`)
      return render(actionCtx(query, state))
    },
    submit: (form, values, state = null) => run(form.submitName, values as Json, { state }),
    items: async (reason = 'load', cursor = null) =>
      need(adapter.items, 'items')({ cursor, reason, preferences } as never),
  }
}
