import type { Actions } from 'dupin'
import { FrameworkError } from '../core/errors.ts'
import type { ActionDef } from './define.ts'

export function buildActions(defs: readonly ActionDef<any>[]): Actions {
  const out: Actions = {}
  for (const def of defs) {
    if (Object.hasOwn(out, def.name)) {
      throw new FrameworkError('DUPLICATE_ACTION', `action "${def.name}" is registered twice`, { id: def.name })
    }
    out[def.name] = (data, ctx) => def.invoke(data, ctx)
  }
  return out
}
