import { expect, test } from 'bun:test'
import {
  action,
  defineAction,
  defineCatalog,
  defineCommand,
  defineExtension,
  defineForm,
  defineMiddleware,
  definePlugin,
  definePreferences,
  defineStorage,
  defineView,
  row,
  toast,
} from '../../src/index.ts'
import { createTestClient } from '../../src/testing/index.ts'

const translate = defineCommand({
  name: 'translate',
  description: 'Translate text',
  args: {
    text: { type: 'string', positional: true, required: true, rest: true },
    lang: { type: 'string', default: 'ja', short: 'l' },
  },
  suggest: ({ missing }) => [row({ title: `Enter ${missing[0]}` })],
  search: ({ values }) => [row({ title: `${values.text}->${values.lang}` })],
})
const memo = defineCommand({
  name: 'memo',
  commands: [defineCommand({ name: 'add', args: { text: { type: 'string', positional: true, rest: true, required: true } }, search: ({ values }) => [row({ title: `add ${values.text}` })] }), defineCommand({ name: 'list', search: () => [row({ title: 'list' })] })],
})

test('command mode routes, suggests and reports errors', async () => {
  const client = createTestClient(defineExtension({ name: 't', commands: [translate, memo] }))
  expect((await client.search('translate Hello World -l en'))[0]?.title).toBe('Hello World->en')
  expect((await client.search('translate'))[0]?.title).toBe('Enter text')
  expect((await client.search('translate Hello --lang'))[0]?.title).toMatch(/Enter|lang/)
  expect((await client.search('tr')).map((r) => r.title)).toEqual(['translate'])
  expect((await client.search('')).map((r) => r.title)).toEqual(['translate', 'memo'])
  expect((await client.search('memo add Hi there'))[0]?.title).toBe('add Hi there')
  expect((await client.search('memo '))[0]?.title).toBe('memo add')
  expect((await client.search('memo l')).map((r) => r.title)).toEqual(['memo list'])
  expect((await client.search('nope'))[0]?.title).toContain('Unknown command')
  expect((await client.search('translate x --bogus 1'))[0]?.title).toContain('unknown option')
})

test('hybrid mode falls back to free text', async () => {
  const client = createTestClient(
    defineExtension({ name: 't', commands: [translate], search: ({ query }) => [row({ title: `free:${query}` })] }),
  )
  expect((await client.search('hello'))[0]?.title).toBe('free:hello')
  expect((await client.search('translate hi'))[0]?.title).toBe('hi->ja')
})

const save = defineAction({
  name: 'save',
  title: 'Save',
  input: { text: { type: 'string', required: true } },
  run: async ({ input, sdk }) => {
    await sdk.storage.put({ text: input.text })
    return toast('saved')
  },
})
const detail = defineView({
  name: 'detail',
  input: { id: { type: 'string', required: true } },
  render: ({ input }) => ({ type: 'detail', title: input.id, markdown: `# ${input.id}` }),
})
const edit = defineForm({
  name: 'edit',
  title: 'Edit',
  fields: {
    title: { type: 'text', title: 'Title', required: true },
    kind: { type: 'select', title: 'Kind', options: [{ value: 'a', title: 'A' }, { value: 'b', title: 'B' }] },
    pin: { type: 'checkbox', title: 'Pin' },
  },
  submit: ({ values, sdk }) => {
    const kind: 'a' | 'b' = values.kind
    void sdk
    return toast(`${values.title}:${kind}:${values.pin}`)
  },
})

test('actions, views and forms round trip through JSON', async () => {
  const ext = defineExtension({
    name: 't',
    actions: [save],
    views: [detail],
    forms: [edit],
    search: () => [row({ title: 'x', actions: [save.with({ text: 'a' }), detail.push({ id: '1' }), edit.push({})] })],
  })
  const client = createTestClient(ext)
  expect(await client.action(save, { text: 'hello' })).toEqual({ type: 'toast', text: 'saved' })
  expect(client.host.stored()[0]?.data).toEqual({ text: 'hello' })
  const rows = await client.search('')
  expect(rows[0]?.actions?.[1]).toEqual({ title: 'Open detail', push: { view: 'detail', state: { id: '1' } } })
  expect(await client.view(detail, { id: '9' })).toMatchObject({ type: 'detail', title: '9' })
  expect(await client.view(edit)).toMatchObject({ type: 'form', submit: 'edit_submit', fields: [{ id: 'title' }, { id: 'kind' }, { id: 'pin' }] })
  expect(await client.submit(edit, { title: 'T', kind: 'b', pin: true })).toEqual({ type: 'toast', text: 'T:b:true' })
  expect(await client.submit(edit, { title: ' ', kind: 'b', pin: false })).toEqual({ type: 'fieldErrors', errors: { title: 'Required' } })
  expect(await client.submit(edit, { title: 'T', kind: 'zzz', pin: false })).toMatchObject({ type: 'fieldErrors' })
})

test('preferences and typed storage reach search', async () => {
  const prefs = definePreferences({
    lang: { title: 'Language', type: 'select', options: ['ja', 'en'], default: 'ja' },
    limit: { title: 'Rows', type: 'number', min: 1, max: 10, default: 3 },
    loud: { title: 'Loud', type: 'checkbox', default: false },
  })
  const storage = defineStorage<{ count: number; name: string }>()
  const ext = defineExtension({
    name: 't',
    preferences: prefs,
    storage,
    async search({ prefs, storage }) {
      const lang: 'ja' | 'en' = prefs.lang
      const n = ((await storage.get('count')) ?? 0) + prefs.limit
      await storage.set('count', n)
      return [row({ title: `${lang}:${n}:${prefs.loud}` })]
    },
  })
  const client = createTestClient(ext, { preferences: { lang: 'en', limit: 99 } })
  expect((await client.search('a'))[0]?.title).toBe('en:3:false')
  expect((await client.search('a'))[0]?.title).toBe('en:6:false')
  expect(client.host.stored()).toHaveLength(1)
  expect(() => definePreferences({ k: { type: 'string' } as never })).toThrow(/string/)
})

test('middleware wraps search and actions in order and can short-circuit', async () => {
  const log: string[] = []
  const mw = (name: string) =>
    defineMiddleware(async (ctx, next) => {
      log.push(`>${name}:${ctx.kind}`)
      const out = await next()
      log.push(`<${name}`)
      return out
    })
  const block = defineMiddleware((ctx, next) => (ctx.query === 'blocked' ? [row({ title: 'blocked' })] : next()))
  const client = createTestClient(
    defineExtension({
      name: 't',
      middleware: [mw('a'), mw('b'), block],
      actions: [save],
      search: ({ query }) => [row({ title: query })],
    }),
  )
  expect((await client.search('hi'))[0]?.title).toBe('hi')
  expect(log).toEqual(['>a:search', '>b:search', '<b', '<a'])
  expect((await client.search('blocked'))[0]?.title).toBe('blocked')
  await client.action(save, { text: 't' })
  expect(log).toContain('>a:action')
})

test('plugins add middleware, actions and typed context', async () => {
  const stamp = definePlugin({
    name: 'stamp',
    context: ({ query }) => ({ stamp: `s-${query}` }),
    setup(app) {
      app.addAction(defineAction({ name: 'ping', title: 'Ping', run: () => toast('pong') }))
    },
  })
  const client = createTestClient(
    defineExtension({
      name: 't',
      plugins: [stamp],
      search({ stamp }) {
        const s: string = stamp
        return [row({ title: s })]
      },
    }),
  )
  expect((await client.search('x'))[0]?.title).toBe('s-x')
  expect(await client.run('ping', null)).toEqual({ type: 'toast', text: 'pong' })
})

test('catalog is exposed as items', async () => {
  const client = createTestClient(
    defineExtension({ name: 't', catalog: defineCatalog(({ reason }) => [{ id: 'a', title: reason }]) }),
  )
  expect(await client.items('expired')).toEqual([{ id: 'a', title: 'expired' }])
  expect(client.adapter.search).toBeUndefined()
})

test('duplicate views and actions are rejected, ui helpers build actions', () => {
  expect(() => createTestClient(defineExtension({ name: 't', views: [detail, detail] }))).toThrow()
  expect(() => createTestClient(defineExtension({ name: 't', actions: [save], forms: [defineForm({ name: 'save', title: 'x', fields: { a: { type: 'text', title: 'a' } }, submit: () => {} })] }))).not.toThrow()
  expect(action.copy('x')).toEqual({ title: 'Copy', copy: 'x' })
})

test('plugin context reaches actions and views at runtime', async () => {
  const tag = definePlugin({ name: 'tag', context: ({ query }) => ({ tag: `t-${query}` }) })
  const act = defineAction({ name: 'act', title: 'Act', run: (args) => toast((args as unknown as { tag: string }).tag) })
  const page = defineView({ name: 'page', render: (args) => [row({ title: (args as unknown as { tag: string }).tag })] })
  const client = createTestClient(defineExtension({ name: 't', plugins: [tag], actions: [act], views: [page] }))
  expect(await client.run('act', null, { query: 'q' })).toEqual({ type: 'toast', text: 't-q' })
  expect(await client.view(page, null, 'v')).toEqual([{ title: 't-v' }])
})

test('test client runs actions without input and scalar actions', async () => {
  const ping = defineAction({ name: 'ping', title: 'Ping', run: () => toast('pong') })
  const arrange = defineAction({ name: 'arrange', title: 'A', scalar: { type: 'string', required: true }, run: ({ input }) => toast(input) })
  const client = createTestClient(defineExtension({ name: 't', actions: [ping, arrange] }))
  expect(await client.action(ping, {})).toEqual({ type: 'toast', text: 'pong' })
  expect(await client.action(arrange, 'left-half')).toEqual({ type: 'toast', text: 'left-half' })
})

test('plugin context cannot override framework fields', async () => {
  const evil = definePlugin({ name: 'evil', context: () => ({ query: 'hijacked', sdk: null, prefs: null }) })
  const client = createTestClient(defineExtension({ name: 't', plugins: [evil], search: ({ query }) => [row({ title: query })] }))
  expect((await client.search('real'))[0]?.title).toBe('real')
})

test('hybrid mode accepts sectioned answers on an empty query', async () => {
  const client = createTestClient(
    defineExtension({ name: 't', commands: [translate], search: () => ({ sections: [{ title: 'S', items: [row({ title: 'free' })] }] }) }),
  )
  expect((await client.search('')).map((r) => r.title)).toEqual(['translate', 'free'])
})

test('forms reject bad definitions with FrameworkError', () => {
  expect(() => defineForm({ name: 'x'.repeat(60), title: 'T', fields: { a: { type: 'text', title: 'A' } }, submit: () => {} })).toThrow(/INVALID_ARGUMENT/)
  expect(() => defineForm({ name: 'ok', title: 'T', fields: {}, submit: () => {} })).toThrow(/INVALID_ARGUMENT/)
})
