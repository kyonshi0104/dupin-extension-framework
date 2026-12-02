import { defineCommand, defineExtension, row } from '@dupin/framework'

const shout = defineCommand({
  name: 'shout',
  description: 'Repeat text in capitals',
  args: {
    text: { type: 'string', positional: true, required: true, rest: true },
    times: { type: 'number', short: 't', default: 1 },
  },
  suggest: ({ missing }) => [row({ title: `shout <${missing[0]}>`, subtitle: 'Type the text to shout' })],
  search: ({ values }) => {
    const text = Array.from({ length: values.times }, () => values.text.toUpperCase()).join(' ')
    return [row({ title: text, text })]
  },
})

export default defineExtension({ name: '__NAME__', commands: [shout] })
