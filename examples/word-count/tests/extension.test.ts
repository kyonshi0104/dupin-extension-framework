import { expect, test } from 'bun:test'
import { createTestClient } from '@dupin/framework/testing'
import extension from '../src/extension.ts'

test('counts words and characters', async () => {
  const client = createTestClient(extension)
  expect((await client.search('Hello World'))[0]).toMatchObject({ title: '2 words', subtitle: '11 characters', text: '2' })
  expect((await client.search('日本語 の テスト'))[0]?.title).toBe('3 words')
  expect((await client.search(''))[0]?.title).toBe('0 words')
})
