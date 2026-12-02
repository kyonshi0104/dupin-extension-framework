import * as host from 'dupin'
import { createAdapter } from '@dupin/framework'
import extension from './extension.ts'

const adapter = createAdapter(extension, { host })

export const items = adapter.items
export const actions = adapter.actions
export const views = adapter.views
