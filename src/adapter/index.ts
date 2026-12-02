import type { Actions, Search } from 'dupin'
import { buildActions } from '../action/registry.ts'
import type { ExtensionDefinition } from '../core/extension.ts'

export interface Adapter {
  readonly search?: Search
  readonly actions?: Actions
}

/** Convert a framework definition into the named exports Dupin's runtime expects. */
export function createAdapter(extension: ExtensionDefinition): Adapter {
  const { search } = extension
  return {
    ...(search && { search: (query, ctx) => search({ ...ctx, query }) }),
    ...(extension.actions && { actions: buildActions(extension.actions) }),
  }
}
