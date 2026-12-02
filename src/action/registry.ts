import { FrameworkError } from '../core/errors.ts'
import type { ActionLike } from './define.ts'

export type Registered = Pick<ActionLike, 'name' | 'invoke'>

/** Collect handlers by name; two registrations of one name is a definition bug. */
export function collectActions(defs: readonly Registered[]): Map<string, Registered> {
  const out = new Map<string, Registered>()
  for (const def of defs) {
    if (out.has(def.name)) {
      throw new FrameworkError('DUPLICATE_ACTION', `action "${def.name}" is registered twice`, { id: def.name })
    }
    out.set(def.name, def)
  }
  return out
}
