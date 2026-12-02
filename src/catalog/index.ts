import type { ItemsContext, ItemsResult, Preferences } from 'dupin'
import type { DupinSDK } from '../core/context.ts'

export interface CatalogArgs {
  readonly cursor: ItemsContext['cursor']
  readonly reason: ItemsContext['reason']
  readonly prefs: Preferences
  readonly sdk: DupinSDK
}

export interface CatalogDef {
  readonly kind: 'catalog'
  readonly load: (args: CatalogArgs) => ItemsResult | Promise<ItemsResult>
}

/** Declare the `items()` catalogue Dupin holds and matches natively. */
export function defineCatalog(load: CatalogDef['load']): CatalogDef {
  return { kind: 'catalog', load }
}
