import type { ActionContext } from 'dupin'
import { FrameworkError } from '../core/errors.ts'
import type { ActionDef, ActionEnv, ActionResult } from './define.ts'

export interface Registered {
  readonly name: string
  invoke(data: unknown, ctx: ActionContext, env: ActionEnv): ActionResult | Promise<ActionResult>
}

/** Collect handlers by name; two registrations of one name is a definition bug. */
export function collectActions(defs: readonly (ActionDef<any> | Registered)[]): Map<string, Registered> {
  const out = new Map<string, Registered>()
  for (const def of defs) {
    if (out.has(def.name)) {
      throw new FrameworkError('DUPLICATE_ACTION', `action "${def.name}" is registered twice`, { id: def.name })
    }
    out.set(def.name, def)
  }
  return out
}
