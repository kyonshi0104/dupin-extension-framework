import type { Item, SearchContext, SearchResult } from 'dupin'
import type { ActionDef } from '../action/define.ts'

export interface SearchArgs extends SearchContext {
  readonly query: string
}

export interface ExtensionDefinition {
  readonly name: string
  readonly actions?: readonly ActionDef<any>[]
  readonly search?: (args: SearchArgs) => SearchResult | Item[] | Promise<SearchResult | Item[]>
}

export function defineExtension<const T extends ExtensionDefinition>(definition: T): T {
  return definition
}
