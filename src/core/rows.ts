import type { Item, SearchResult } from 'dupin'

/** Flatten a search answer (array, list or sectioned list) to its rows. */
export function toItems(result: SearchResult | Item[]): Item[] {
  if (Array.isArray(result)) return result
  if ('sections' in result) return result.sections.flatMap((s) => s.items.map((i) => ({ section: s.title, ...i })))
  return result.items
}
