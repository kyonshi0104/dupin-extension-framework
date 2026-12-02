import { expect, test } from 'bun:test'
import { createTestClient } from '@dupin/framework/testing'
import extension from '../src/extension.ts'

test('runs a command, and helps while the input is unfinished', async () => {
  const client = createTestClient(extension)
  expect((await client.search('shout hi there -t 2'))[0]?.title).toBe('HI THERE HI THERE')
  expect((await client.search('shout'))[0]?.title).toBe('shout <text>')
  expect((await client.search('sh')).map((r) => r.title)).toEqual(['shout'])
})
