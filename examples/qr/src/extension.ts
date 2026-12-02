import { action, defineAction, defineExtension, row, toast } from '@dupin/framework'

const API = 'https://api.qrserver.com/v1/create-qr-code/'

export const qrUrl = (text: string, size: number) => `${API}?size=${size}x${size}&data=${encodeURIComponent(text)}`

const copyLink = defineAction({
  name: 'copy_link',
  title: 'Copy image link',
  input: { text: { type: 'string', required: true }, size: { type: 'number', default: 300 } },
  async run({ input, sdk }) {
    await sdk.clipboard.writeText(qrUrl(input.text, input.size))
    return toast('Link copied')
  },
})

export default defineExtension({
  name: 'qr',
  actions: [copyLink],
  search({ query }) {
    if (!query) return []
    const url = qrUrl(query, 300)
    return [
      row({
        title: `QR code for “${query}”`,
        subtitle: 'Enter opens the image',
        url,
        actions: [copyLink.with({ text: query }), action.copy(query, 'Copy text')],
      }),
    ]
  },
})
