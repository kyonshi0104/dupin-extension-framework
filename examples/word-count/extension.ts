import { defineExtension, row } from '../../src/index.ts'

export default defineExtension({
  name: 'word-count',
  search({ query }) {
    const text = query.trim()
    const count = text ? text.split(/\s+/u).length : 0
    return [row({ title: `${count} words`, subtitle: `${query.length} characters`, text: String(count) })]
  },
})
