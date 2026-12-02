import { expect, test } from 'bun:test'
import { createTestClient } from '@dupin/framework/testing'
import extension from '../src/extension.ts'

test('greets the query', async () => {
  const client = createTestClient(extension)
  expect((await client.search('Dupin'))[0]?.title).toBe('Hello, Dupin!')
})
