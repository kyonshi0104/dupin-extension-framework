import { createAdapter } from '../../src/index.ts'
import extension from './extension.ts'

const adapter = createAdapter(extension)

export const search = adapter.search
export const actions = adapter.actions
