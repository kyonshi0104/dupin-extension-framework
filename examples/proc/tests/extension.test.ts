import { expect, test } from 'bun:test'
import { createTestClient } from '@dupin/framework/testing'
import extension, { parse } from '../src/extension.ts'

const stdout = '  1  0.1  8192 /sbin/launchd\n 42 12.5 204800 /Applications/Foo.app/Foo\nnoise\n'

test('parses ps output', () => {
  expect(parse(stdout)).toHaveLength(2)
})

test('lists processes as a catalogue and terminates one', async () => {
  const client = createTestClient(extension, { exec: { processes: { stdout }, terminate: { code: 0 } } })
  const answer = (await client.items()) as unknown as { ttl: number; items: { id: string; title: string; actions: { data: { pid: number } }[] }[] }
  expect(answer.ttl).toBe(5)
  expect(answer.items.map((i) => i.title)).toEqual(['launchd', 'Foo'])
  expect(await client.run('terminate', answer.items[1]!.actions[0]!.data)).toEqual({ type: 'toast', text: 'Sent TERM to 42' })
  expect(client.host.invalidations()).toBe(1)
  expect(client.adapter.search).toBeUndefined()
})
