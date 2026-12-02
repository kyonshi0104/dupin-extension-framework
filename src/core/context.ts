import type { Preferences } from 'dupin'

/** The `dupin` host module: its services and `DupinError`. Passed in explicitly, never imported. */
export type DupinSDK = typeof import('dupin')

export type { Preferences }
