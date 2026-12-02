import { defineExtension, row } from '@dupin/framework'

export default defineExtension({
  name: '__NAME__',
  search({ query }) {
    return [row({ title: query ? `Hello, ${query}!` : 'Type something', text: query })]
  },
})
