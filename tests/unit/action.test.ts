import { expect, test } from 'bun:test'
import { createAdapter, defineAction, defineExtension, FrameworkError, row, toast } from '../../src/index.ts'

const ctx = { query: '', state: null, preferences: {} }

const save = defineAction({
  name: 'save',
  title: 'Save memo',
  input: { text: { type: 'string', required: true }, pinned: { type: 'boolean', default: false } },
  run: ({ input }) => toast(`saved ${input.text} ${input.pinned}`),
})

test('with() serializes to a run action', () => {
  expect(save.with({ text: 'hi', pinned: false })).toEqual({
    title: 'Save memo',
    run: 'save',
    data: { text: 'hi', pinned: false },
  })
})

test('adapter round trip validates payloads', async () => {
  const ext = defineExtension({
    name: 'memo',
    actions: [save],
    search: ({ query }) => [row({ title: query, actions: [save.with({ text: query })] })],
  })
  const adapter = createAdapter(ext)
  const rows = (await adapter.search!('hello', { limit: 10 })) as { actions: { data: unknown }[] }[]
  const data = rows[0]!.actions[0]!.data
  expect(await adapter.actions!.save!(data as never, ctx)).toEqual({ type: 'toast', text: 'saved hello false' })
  expect(await adapter.actions!.save!({ text: 1 } as never, ctx)).toMatchObject({ type: 'toast', text: expect.stringContaining('must be string') })
  expect(await adapter.actions!.save!(null, ctx)).toMatchObject({ type: 'toast', text: expect.stringContaining('required') })
})

test('duplicate action names are rejected', () => {
  expect(() => createAdapter(defineExtension({ name: 'x', actions: [save, save] }))).toThrow(/DUPLICATE_ACTION/)
})

test('row enforces limits', () => {
  expect(() => row({ title: 'a\nb' })).toThrow()
  expect(() => row({ title: 'x'.repeat(513) })).toThrow()
})

test('scalar actions carry a bare value as data', async () => {
  const arrange = defineAction({
    name: 'arrange',
    title: 'Arrange',
    scalar: { type: 'string', required: true },
    run: ({ input }) => toast(`arranged ${input}`),
  })
  expect(arrange.with('left-half')).toEqual({ title: 'Arrange', run: 'arrange', data: 'left-half' })
  const adapter = createAdapter(defineExtension({ name: 'x', actions: [arrange] }))
  expect(await adapter.actions!.arrange!('right-half', ctx)).toEqual({ type: 'toast', text: 'arranged right-half' })
  expect(await adapter.actions!.arrange!(5 as never, ctx)).toMatchObject({ type: 'toast', text: expect.stringContaining('must be string') })
})

test('with() ignores undefined extras and unknown keys', () => {
  expect(save.with({ text: 'x' }, { title: undefined, confirm: undefined } as never)).toEqual({ title: 'Save memo', run: 'save', data: { text: 'x', pinned: false } })
  expect(save.with({ text: 'x' }, { confirm: 'Sure?', needsFile: true } as never)).toEqual({ title: 'Save memo', run: 'save', data: { text: 'x', pinned: false }, confirm: 'Sure?' })
})

test('error messages are clipped by UTF-8 bytes, not characters', async () => {
  const long = 'あ'.repeat(400)
  const boom = defineAction({ name: 'boom', title: 'Boom', run: () => { throw new FrameworkError('EXECUTION_FAILED', long) } })
  const adapter = createAdapter(defineExtension({ name: 'x', actions: [boom], search: () => { throw new FrameworkError('EXECUTION_FAILED', long) } }))
  const toastResult = (await adapter.actions!.boom!(null, ctx)) as { text: string }
  expect(new TextEncoder().encode(toastResult.text).length).toBeLessThanOrEqual(512)
  const rows = (await adapter.search!('q', { limit: 5 })) as { title: string }[]
  expect(new TextEncoder().encode(rows[0]!.title).length).toBeLessThanOrEqual(512)
})
