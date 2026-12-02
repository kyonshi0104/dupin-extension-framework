import type { Preferences } from 'dupin'
import type { ActionDef } from '../action/define.ts'
import type { DupinSDK } from '../core/context.ts'
import type { Middleware } from '../middleware/index.ts'

export interface PluginApp {
  use(middleware: Middleware): void
  addAction(action: ActionDef<any>): void
}

export interface PluginBase {
  readonly query: string
  readonly prefs: Preferences
  readonly sdk: DupinSDK
}

export interface Plugin<E extends object = {}> {
  readonly name: string
  setup?(app: PluginApp): void
  /** Extra fields merged into every handler's arguments. Inferred into `search`'s argument type. */
  context?(base: PluginBase): E
}

export function definePlugin<E extends object = {}>(plugin: Plugin<E>): Plugin<E> {
  return plugin
}

type UnionToIntersection<U> = (U extends unknown ? (k: U) => void : never) extends (k: infer I) => void ? I : never

export type PluginContext<Ps extends readonly Plugin<any>[]> = [Ps[number]] extends [never]
  ? {}
  : UnionToIntersection<Ps[number] extends infer P ? (P extends Plugin<infer E> ? E : never) : never>
