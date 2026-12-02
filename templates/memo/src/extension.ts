import type { Json } from 'dupin'
import { defineAction, defineExtension, defineForm, defineView, pop, row } from '@dupin/framework'

interface Memo {
  title: string
  body: string
}

const asMemo = (data: Json): Memo => data as unknown as Memo

const create = defineForm({
  name: 'new_memo',
  title: 'New memo',
  fields: {
    title: { type: 'text', title: 'Title', required: true },
    body: { type: 'textarea', title: 'Body' },
  },
  async submit({ values, sdk }) {
    await sdk.storage.put({ title: values.title, body: values.body })
    return pop('Saved')
  },
})

const show = defineView({
  name: 'show',
  input: { id: { type: 'string', required: true } },
  async render({ input, sdk }) {
    const record = await sdk.storage.get(input.id)
    if (!record) return [row({ title: 'This memo no longer exists' })]
    const memo = asMemo(record.data)
    return { type: 'detail', title: memo.title, markdown: memo.body }
  },
})

const remove = defineAction({
  name: 'remove',
  title: 'Delete',
  input: { id: { type: 'string', required: true } },
  async run({ input, sdk }) {
    await sdk.storage.delete(input.id)
    return { type: 'refresh', toast: 'Deleted' }
  },
})

export default defineExtension({
  name: '__NAME__',
  forms: [create],
  views: [show],
  actions: [remove],
  async search({ query, sdk }) {
    const { records } = await sdk.storage.list({ limit: 50 })
    const words = query.toLowerCase().split(/\s+/u).filter(Boolean)
    const memos = records
      .map((r) => ({ id: r.id, memo: asMemo(r.data) }))
      .filter(({ memo }) => words.every((w) => `${memo.title} ${memo.body}`.toLowerCase().includes(w)))
      .map(({ id, memo }) =>
        row({
          title: memo.title,
          subtitle: memo.body.split('\n')[0] ?? '',
          text: memo.body,
          actions: [show.push({ id }, { title: 'Open' }), remove.with({ id }, { confirm: 'Delete this memo?' })],
        }),
      )
    return [row({ title: 'New memo', actions: [create.push({})] }), ...memos]
  },
})
