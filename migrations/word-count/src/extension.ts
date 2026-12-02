import { defineExtension, row } from '@dupin/framework'

export default defineExtension({
  name: 'word-count',
  search({ query }) {
    if (!query) return []
    const count = query.split(/\s+/u).length
    return [row({ title: `${count} words`, text: String(count) })]
  },
})
