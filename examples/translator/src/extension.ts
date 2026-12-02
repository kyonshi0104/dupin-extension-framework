import { defineCommand, defineExtension, definePreferences, row } from '@dupin/framework'

export const preferences = definePreferences({
  lang: { title: 'Default language', type: 'select', options: ['ja', 'en', 'fr', 'de'], default: 'ja' },
})

const translate = defineCommand({
  name: 'translate',
  description: 'Translate text',
  args: {
    text: { type: 'string', positional: true, required: true, rest: true },
    lang: { type: 'string', short: 'l', validate: (v: string) => (/^[a-z]{2}$/.test(v) ? undefined : 'language must be a two-letter code') },
    from: { type: 'string', default: 'en' },
  },
  suggest: ({ missing }) => [row({ title: `translate <${missing[0]}>`, subtitle: 'Type the text to translate' })],
  async search({ values, prefs, sdk }) {
    const lang = values.lang ?? preferences.parse(prefs).lang
    const url = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(values.text)}&langpair=${values.from}|${lang}`
    const response = await sdk.http.fetch(url)
    const body = (await response.json()) as { responseData?: { translatedText?: string } }
    const text = body.responseData?.translatedText
    return text ? [row({ title: text, subtitle: `${values.from} → ${lang}`, text })] : [row({ title: 'No translation found' })]
  },
})

export default defineExtension({ name: 'translator', preferences, commands: [translate] })
