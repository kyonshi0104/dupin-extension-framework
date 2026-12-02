import type { Preferences } from 'dupin'
import type { DupinSDK } from '../core/context.ts'

export interface MiddlewareContext {
  readonly kind: 'search' | 'action' | 'view' | 'items'
  /** Command path, action name, view name or `search`. */
  readonly name: string
  readonly query: string
  readonly prefs: Preferences
  readonly sdk: DupinSDK
  /** Scratch space shared by the middleware of one call. */
  readonly vars: Record<string, unknown>
}

export type Middleware = (ctx: MiddlewareContext, next: () => Promise<unknown>) => unknown

export function defineMiddleware(middleware: Middleware): Middleware {
  return middleware
}

/** Run `final` inside the onion of `middleware`; a middleware may short-circuit by not calling `next`. */
export function runMiddleware<T>(
  middleware: readonly Middleware[],
  ctx: MiddlewareContext,
  final: () => T | Promise<T>,
): Promise<T> {
  let last = -1
  const dispatch = async (index: number): Promise<unknown> => {
    if (index <= last) throw new Error('next() called more than once')
    last = index
    const current = middleware[index]
    return current ? current(ctx, () => dispatch(index + 1)) : final()
  }
  return dispatch(0) as Promise<T>
}
