import { defineCommand, defineExtension, defineForm, definePreferences, defineStorage, defineView, row } from '../../src/index.ts'

type Equal<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false
const assert = <T extends true>(_?: T) => {}

defineCommand({
  name: 'c',
  args: { a: { type: 'string', required: true }, b: { type: 'number', default: 1 }, c: { type: 'boolean' } },
  search({ values }) {
    assert<Equal<typeof values, { a: string; b: number; c?: boolean }>>()
    // @ts-expect-error the helper really detects a mismatch
    assert<Equal<typeof values, { a: number }>>()
    return []
  },
})

const view = defineView({ name: 'v', input: { id: { type: 'string', required: true } }, render: () => [] })
view.push({ id: '1' })
// @ts-expect-error missing id
view.push({})

defineForm({
  name: 'f',
  title: 'F',
  fields: { kind: { type: 'select', title: 'K', options: [{ value: 'x', title: 'X' }, { value: 'y', title: 'Y' }] }, ok: { type: 'checkbox', title: 'O' }, t: { type: 'text', title: 'T' } },
  submit({ values }) {
    assert<Equal<typeof values, { kind: 'x' | 'y'; ok: boolean; t: string }>>()
  },
})

defineExtension({
  name: 'e',
  preferences: definePreferences({ n: { title: 'N', type: 'number', min: 0, max: 5, default: 1 }, s: { title: 'S', type: 'select', options: ['a', 'b'], default: 'a' } }),
  storage: defineStorage<{ count: number }>(),
  async search({ prefs, storage }) {
    assert<Equal<typeof prefs, { n: number; s: 'a' | 'b' }>>()
    const c = await storage.get('count')
    assert<Equal<typeof c, number | undefined>>()
    // @ts-expect-error unknown key
    await storage.get('nope')
    return [row({ title: 'x' })]
  },
})
