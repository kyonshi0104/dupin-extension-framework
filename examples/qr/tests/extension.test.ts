import { expect, test } from 'bun:test'
import { createTestClient } from '@dupin/framework/testing'
import extension, { qrUrl } from '../src/extension.ts'

test('builds a QR link row with typed actions', async () => {
  const client = createTestClient(extension)
  expect(await client.search('')).toEqual([])
  const [first] = await client.search('hello world')
  expect(first?.url).toBe(qrUrl('hello world', 300))
  expect(first?.actions?.[0]).toEqual({ title: 'Copy image link', run: 'copy_link', data: { text: 'hello world', size: 300 } })
})
