---
layout: home
hero:
  name: '@dupin/framework'
  text: Type-safe framework for Dupin extensions
  tagline: Build Dupin extensions with typed actions, commands, views, forms, and an in-memory test client—compiling to standard Dupin SDK exports.
  actions:
    - theme: brand
      text: Quick Start
      link: /quick-start
    - theme: alt
      text: Concepts
      link: /concepts
    - theme: alt
      text: API Reference
      link: /api
features:
  - title: Typed actions
    details: Define actions once with defineAction(). Call .with(payload) to build serializable row actions with compile-time checking and runtime validation.
  - title: Structured commands
    details: Parse positional arguments, flags, and subcommands with defineCommand(). Incomplete input triggers suggestions instead of errors.
  - title: Views, forms, and state
    details: Type-safe page state, form values, preferences, and key-value storage, checked against package.json before Dupin loads your bundle.
  - title: Fast unit testing
    details: Test searches, actions, views, and forms in memory with createTestClient, then verify the built bundle with dupin ext test.
---

## Example

```ts
// src/extension.ts
import { defineAction, defineExtension, row, toast } from '@dupin/framework'

const copyCount = defineAction({
  name: 'copy_count',
  title: 'Copy count',
  input: { count: { type: 'number', required: true } },
  async run({ input, sdk }) {
    await sdk.clipboard.writeText(String(input.count))
    return toast(`Copied ${input.count}`)
  },
})

export default defineExtension({
  name: 'word-count',
  actions: [copyCount],
  search({ query }) {
    if (!query) return []
    const count = query.split(/\s+/u).length
    return [row({ title: `${count} words`, actions: [copyCount.with({ count })] })]
  },
})
```

`dupin-fw build` bundles `src/extension.ts` into a single minified ES module (`dist/main.js`) with the exact named exports Dupin expects (`search`, `actions`, `views`, `items`). You can drop down to the raw Dupin SDK at any time via `sdk` and `native`.

## Get started

`@dupin/framework` is not published to npm yet. Clone the repository and run the CLI directly with [Bun](https://bun.sh):

```sh
git clone https://github.com/tanahiro2010/dupin-extension-framework
cd dupin-extension-framework && bun install
bun src/cli/main.ts create ../my-extension --template basic   # or: command, memo
cd ../my-extension && bun install && bun test
```

See the [Quick Start](quick-start) guide to build, validate, and run your extension in Dupin.
