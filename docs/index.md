---
layout: home
hero:
  name: '@dupin/framework'
  text: Dupin extensions, declared and type-checked
  tagline: A thin layer over the Dupin extension SDK. Simple extensions stay simple; payloads, views and forms stay typed.
  actions:
    - theme: brand
      text: API
      link: /api
    - theme: alt
      text: Testing without Dupin
      link: /testing
features:
  - title: Typed actions
    details: defineAction().with(payload) turns a typed payload into the serializable row action Dupin runs, and validates it again at run time.
  - title: Commands and unfinished input
    details: Positional and named arguments, subcommands and suggestions. Half-typed input is guidance, never an error.
  - title: Views, forms, preferences, storage
    details: Typed form values, typed page state, typed preferences and key-value storage, all checked against package.json.
  - title: Tested on the real runtime
    details: Every example and all eight ported upstream extensions replay their fixtures with dupin ext test.
---

## Quick start

```sh
# the package is not on npm yet: run the CLI from a clone of the repository
bun src/cli/main.ts create ../my-extension --template basic   # or: command, memo
cd ../my-extension && bun install
bun test            # no Dupin needed
bun run check       # bundle and validate package.json
```

```ts
// src/extension.ts
import { defineExtension, row } from '@dupin/framework'

export default defineExtension({
  name: 'word-count',
  search({ query }) {
    const count = query ? query.split(/\s+/u).length : 0
    return [row({ title: `${count} words`, text: String(count) })]
  },
})
```

`dupin-fw build` generates the entry module Dupin loads, so there is no boilerplate file.
