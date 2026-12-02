import { expect, test } from 'bun:test'
import { createTestClient } from '@dupin/framework/testing'
import extension from '../src/extension.ts'

const reply = (text: string) => ({ json: { responseData: { translatedText: text } } })
const http = {
  'https://api.mymemory.translated.net/get?q=Hello%20World&langpair=en|ja': reply('こんにちは世界'),
  'https://api.mymemory.translated.net/get?q=Hello%20World&langpair=en|fr': reply('Bonjour le monde'),
}

test('translates using the preference language, then an explicit one', async () => {
  const client = createTestClient(extension, { http })
  expect((await client.search('translate Hello World'))[0]).toMatchObject({ title: 'こんにちは世界', subtitle: 'en → ja' })
  expect((await client.search('translate Hello World -l fr'))[0]?.title).toBe('Bonjour le monde')
  expect(createTestClient(extension, { http, preferences: { lang: 'fr' } }).search('translate Hello World')).resolves.toMatchObject([{ title: 'Bonjour le monde' }])
})

test('incomplete and invalid input give guidance, not errors', async () => {
  const client = createTestClient(extension, { http })
  expect((await client.search('translate'))[0]?.title).toBe('translate <text>')
  expect((await client.search('translate Hi -l english'))[0]?.title).toBe('language must be a two-letter code')
  expect((await client.search('')).map((r) => r.title)).toEqual(['translate'])
  expect(client.host.requests).toHaveLength(0)
})
