import { defineExtension, row } from '@dupin/framework'

export default defineExtension({
  name: 'word-count',
  search({ query }) {
    const count = query ? query.split(/\s+/u).length : 0
    return [row({ title: `${count} words`, subtitle: `${Array.from(query).length} characters`, text: String(count) })]
  },
})
