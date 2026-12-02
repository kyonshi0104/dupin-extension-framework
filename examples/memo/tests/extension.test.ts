import { expect, test } from 'bun:test'
import { createTestClient } from '@dupin/framework/testing'
import extension from '../src/extension.ts'

test('create, find, view and delete a memo', async () => {
  const client = createTestClient(extension)
  expect(await client.search('')).toHaveLength(1)

  const form = await client.view({ name: 'new_memo' } as never)
  expect(form).toMatchObject({ type: 'form', submit: 'new_memo_submit' })
  expect(await client.run('new_memo_submit', { title: 'Tea', body: 'Green tea\nsecond line' })).toEqual({ type: 'pop', toast: 'Saved' })
  expect(await client.run('new_memo_submit', { title: '', body: '' })).toMatchObject({ type: 'fieldErrors' })

  const rows = await client.search('green')
  expect(rows.map((r) => r.title)).toEqual(['New memo', 'Tea'])
  const [open, del] = rows[1]!.actions!
  const id = (open as unknown as { push: { state: { id: string } } }).push.state.id
  expect(await client.view({ name: 'show' } as never, { id })).toMatchObject({ type: 'detail', title: 'Tea' })
  expect((del as { confirm?: string }).confirm).toBe('Delete this memo?')
  expect(await client.run('remove', { id })).toEqual({ type: 'refresh', toast: 'Deleted' })
  expect(await client.search('green')).toHaveLength(1)
})
