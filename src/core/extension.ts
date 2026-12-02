import type { Actions, Events, Filters, Item, Items, Preferences, SearchContext, SearchResult, Views } from 'dupin'
import type { ActionDef } from '../action/define.ts'
import type { CatalogDef } from '../catalog/index.ts'
import type { CommandDef } from '../command/define.ts'
import type { Middleware } from '../middleware/index.ts'
import type { Plugin, PluginContext } from '../plugin/index.ts'
import type { PreferencesDef } from '../prefs/index.ts'
import type { StorageDef, TypedStorage } from '../storage/index.ts'
import type { FormDef } from '../view/form.ts'
import type { ViewDef } from '../view/define.ts'
import type { DupinSDK } from './context.ts'

export type SearchArgs<Pr = {}, St = undefined> = SearchContext & {
  /** The query, trimmed. */
  readonly query: string
  /** The query exactly as Dupin passed it. */
  readonly rawQuery: string
  readonly prefs: Pr
  readonly storage: [St] extends [undefined] ? undefined : TypedStorage<St>
  /** Escape hatch: the host module you passed to `createAdapter`. */
  readonly sdk: DupinSDK
}

export type Rows = SearchResult | Item[]

/** Anything Dupin's runtime accepts that the framework does not wrap. Wins over generated exports. */
export interface NativeExports {
  readonly items?: Items
  readonly events?: Events
  readonly filters?: Filters
  readonly views?: Views
  readonly actions?: Actions
}

export interface ExtensionDefinition<
  Pr = {},
  St = undefined,
  Ps extends readonly Plugin<any>[] = readonly Plugin<any>[],
> {
  readonly name: string
  readonly preferences?: PreferencesDef<Pr>
  readonly storage?: StorageDef<St>
  readonly plugins?: Ps
  readonly middleware?: readonly Middleware[]
  readonly commands?: readonly CommandDef<any>[]
  readonly actions?: readonly ActionDef<any>[]
  readonly views?: readonly ViewDef<any>[]
  readonly forms?: readonly FormDef<any>[]
  readonly catalog?: CatalogDef
  /** Free text handler. With `commands` it runs when no command matches (hybrid mode). */
  readonly search?: (args: SearchArgs<Pr, St> & PluginContext<Ps>) => Rows | Promise<Rows>
  readonly native?: NativeExports
}

export function defineExtension<Pr = {}, St = undefined, const Ps extends readonly Plugin<any>[] = []>(
  definition: ExtensionDefinition<Pr, St, Ps>,
): ExtensionDefinition<Pr, St, Ps> {
  return definition
}

export type { Preferences }
