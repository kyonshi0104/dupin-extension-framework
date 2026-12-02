import type { Action, ActionEffect, Item } from 'dupin'

const encoder = new TextEncoder()

function limit(field: string, value: string | undefined, bytes: number, oneLine = false): void {
  if (value === undefined) return
  if (encoder.encode(value).length > bytes) throw new RangeError(`row.${field} exceeds ${bytes} bytes`)
  if (oneLine && /[\r\n]/.test(value)) throw new RangeError(`row.${field} must be a single line`)
}

/** Build a row. Validates the limits Dupin would reject the whole answer for. */
export function row<const T extends Item>(item: T): T {
  limit('title', item.title, 512, true)
  limit('subtitle', item.subtitle, 2048)
  limit('id', item.id, 128)
  if (item.actions && item.actions.length > 8) throw new RangeError('row.actions exceeds 8 entries')
  return item
}

export function section<T extends Item>(title: string, items: T[]): { title: string; items: T[] } {
  return { title, items }
}

export const action = {
  copy: (text: string, title = 'Copy'): Action => ({ title, copy: text }),
  paste: (text: string, title = 'Paste'): Action => ({ title, paste: text }),
  open: (url: string, title = 'Open'): Action => ({ title, open: url }),
  reveal: (path: string, title = 'Reveal in Finder'): Action => ({ title, reveal: path }),
}

export const toast = (text: string): ActionEffect => ({ type: 'toast', text })
export const hide = (): ActionEffect => ({ type: 'hide' })
export const pop = (toastText?: string): ActionEffect =>
  toastText === undefined ? { type: 'pop' } : { type: 'pop', toast: toastText }
