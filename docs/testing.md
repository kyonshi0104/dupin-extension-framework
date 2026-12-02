# Testing

```ts
import { createTestClient } from '@dupin/framework/testing'

const client = createTestClient(extension, {
  preferences: { lang: 'fr' },
  http: { 'https://api.example.com/x': { json: { ok: true } } },
  exec: { processes: { stdout: '1 0.0 10 init\n' } },
})
await client.search('hello')            // rows, sections flattened
await client.action(save, { text: 'x' }) // payload validated and JSON round-tripped
await client.view(detail, { id: '1' })
await client.submit(form, { title: 'T' })
await client.items('load')
client.host.stored()                    // in-memory storage
client.host.requests                    // recorded http requests
```

Unlisted host services fail as `unavailable`, like `dupin ext run`. Type safety is tested with `// @ts-expect-error`
checked by `bun run typecheck`.

## Against the real runtime

`bun run test:contract` builds each example and runs it through `dupin ext check` and `dupin ext test`
(fixtures live in `examples/*/fixtures`). Set `DUPIN_BIN` to point at another Dupin binary; the test is skipped when none exists.
Record expectations with `dupin ext test <dir> --update`.

Dupin's JavaScript runtime is QuickJS: there is no `TextEncoder`, timers, `console` or `Intl`. The framework avoids all of them;
keep your own code (and dependencies) free of them too.
