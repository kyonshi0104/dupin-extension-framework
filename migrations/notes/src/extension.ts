import type { Accessory, Json, Section } from 'dupin'
import { action, defineAction, defineExtension, defineView, pop, row } from '@dupin/framework'

const LABELS = [
  { value: 'none', title: 'None' },
  { value: 'home', title: 'Home' },
  { value: 'work', title: 'Work' },
  { value: 'errands', title: 'Errands' },
]

interface Note {
  key: string
  title: string
  body: string
  pinned: boolean
  label: string
}
interface Stored {
  id: string
  createdAt: string
  data: Note
}

const asStored = (record: unknown) => record as Stored

const read = defineView({
  name: 'note',
  input: { id: { type: 'string' } },
  async render({ input, sdk }) {
    const stored = input.id ? await sdk.storage.get(input.id) : undefined
    if (!stored) return { type: 'list', items: [], emptyText: 'This note was deleted.' }
    const { id, createdAt, data: note } = asStored(stored)
    return {
      type: 'detail',
      title: note.title,
      markdown: note.body,
      metadata: [
        { label: 'Created', text: createdAt.slice(0, 10) },
        { label: 'Pinned', text: note.pinned ? 'Yes' : 'No' },
      ],
      actions: [
        edit.push({ id }, { title: 'Edit' }),
        ...(note.body ? [action.copy(note.body, 'Copy Text')] : []),
        remove.with({ id }, { confirm: 'Delete this note?' }),
      ],
    }
  },
})

const edit = defineView({
  name: 'edit',
  input: { id: { type: 'string' }, title: { type: 'string' } },
  async render({ input, sdk }) {
    const stored = input.id ? await sdk.storage.get(input.id) : undefined
    const note: Omit<Note, 'key'> = stored
      ? asStored(stored).data
      : { title: input.title ?? '', body: '', pinned: false, label: 'none' }
    return {
      type: 'form',
      title: stored ? 'Edit Note' : 'New Note',
      submit: save.name,
      submitTitle: 'Save',
      fields: [
        { type: 'text', id: 'title', title: 'Title', required: true, default: note.title, placeholder: 'What is it about?' },
        { type: 'textarea', id: 'body', title: 'Note', default: note.body },
        { type: 'checkbox', id: 'pinned', title: 'Pinned', default: note.pinned },
        { type: 'select', id: 'label', title: 'Label', options: LABELS, default: note.label },
      ],
    }
  },
})

const save = defineAction({
  name: 'save',
  title: 'Save',
  input: {
    title: { type: 'string', required: true },
    body: { type: 'string', default: '' },
    pinned: { type: 'boolean', default: false },
    label: { type: 'string', default: 'none' },
  },
  async run({ input, ctx, sdk }) {
    const all = (await sdk.storage.list({ limit: 200 })).records.map(asStored)
    const id = (ctx.state as { id?: string } | null)?.id
    const editing = all.find((note) => note.id === id)
    const title = input.title.trim()
    if (all.some((n) => n.id !== id && n.data.title.toLowerCase() === title.toLowerCase())) {
      return { type: 'fieldErrors', errors: { title: 'Another note has this title' } }
    }
    let key = editing?.data.key ?? `note-${Date.now().toString(36)}-${all.length}`
    while (!editing && all.some((n) => n.data.key === key)) key += '+'
    await sdk.storage.put({ key, title, body: input.body, pinned: input.pinned, label: input.label } as Json, { key })
    return pop(editing ? 'Saved' : 'Note added')
  },
})

const remove = defineAction({
  name: 'remove',
  title: 'Delete',
  input: { id: { type: 'string', required: true } },
  async run({ input, sdk }) {
    await sdk.storage.delete(input.id)
    return pop('Deleted')
  },
})

export default defineExtension({
  name: 'notes',
  views: [read, edit],
  actions: [save, remove],
  async search({ query, sdk }) {
    const words = query.toLowerCase().split(/\s+/u).filter(Boolean)
    const found = (await sdk.storage.list({ limit: 200 })).records
      .map(asStored)
      .filter(({ data }) => words.every((w) => `${data.title}\n${data.body}`.toLowerCase().includes(w)))
      .sort((a, b) => Number(b.data.pinned) - Number(a.data.pinned))
    const sections: Section[] = []
    if (found.length) {
      sections.push({
        title: 'Notes',
        items: found.map(({ id, data }) => {
          const accessories: Accessory[] = []
          if (data.pinned) accessories.push({ tag: 'Pinned' })
          const label = LABELS.find((o) => o.value === data.label)
          if (label && label.value !== 'none') accessories.push({ text: label.title })
          return row({
            id,
            title: data.title,
            subtitle: data.body.split('\n')[0] ?? '',
            accessories,
            actions: [read.push({ id }, { title: 'Read' }), edit.push({ id }, { title: 'Edit' })],
          })
        }),
      })
    }
    sections.push({
      title: 'New',
      items: [
        row({
          id: 'new',
          title: query ? `New note “${query}”` : 'New note',
          actions: [edit.push({ title: query }, { title: 'Write' })],
        }),
      ],
    })
    return { sections }
  },
})
