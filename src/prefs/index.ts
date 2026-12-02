import type { Preferences, PreferenceDeclaration } from 'dupin'
import { FrameworkError } from '../core/errors.ts'

export type PrefSpec =
  | { readonly title: string; readonly type: 'checkbox'; readonly default: boolean }
  | { readonly title: string; readonly type: 'select'; readonly options: readonly string[]; readonly default: string }
  | { readonly title: string; readonly type: 'number'; readonly min: number; readonly max: number; readonly default: number }

type PrefValue<S> = S extends { type: 'checkbox' }
  ? boolean
  : S extends { type: 'select'; options: readonly (infer O)[] }
    ? O
    : number

export type PreferenceValues<D extends Record<string, PrefSpec>> = { [K in keyof D]: PrefValue<D[K]> }

export interface PreferencesDef<V> {
  /** Ready to paste into `dupin.preferences` in package.json. */
  readonly declarations: Record<string, PreferenceDeclaration>
  /** Read typed values from `ctx.preferences`, falling back to each default. */
  parse(raw: Preferences): V
}

/** Dupin has no string or secret preference type; only checkbox, select and number exist. */
export function definePreferences<const D extends Record<string, PrefSpec>>(
  declarations: D,
): PreferencesDef<PreferenceValues<D>> {
  const entries = Object.entries(declarations)
  if (entries.length > 16) throw new FrameworkError('UNSUPPORTED_API', 'Dupin allows at most 16 preferences')
  for (const [key, spec] of entries) {
    if ((spec.type as string) === 'string') {
      throw new FrameworkError('UNSUPPORTED_API', `preference "${key}": Dupin has no string preference type`, {
        hint: 'use checkbox, select or number; keep secrets out of preferences',
      })
    }
  }
  return {
    declarations: declarations as unknown as Record<string, PreferenceDeclaration>,
    parse(raw) {
      const out: Record<string, unknown> = {}
      for (const [key, spec] of entries) {
        const value = raw[key]
        const ok =
          spec.type === 'checkbox'
            ? typeof value === 'boolean'
            : spec.type === 'select'
              ? typeof value === 'string' && spec.options.includes(value)
              : typeof value === 'number' && value >= spec.min && value <= spec.max
        out[key] = ok ? value : spec.default
      }
      return out as PreferenceValues<D>
    },
  }
}
