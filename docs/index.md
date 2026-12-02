---
layout: home
hero:
  name: '@dupin/framework'
  text: Dupin extensions, declared and type-checked
  tagline: A thin layer over the Dupin extension SDK. Simple extensions stay simple; payloads, views and forms stay typed.
  actions:
    - theme: brand
      text: Quick start
      link: /quick-start
    - theme: alt
      text: Concepts
      link: /concepts
    - theme: alt
      text: API
      link: /api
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
git clone https://github.com/tanahiro2010/dupin-extension-framework && cd dupin-extension-framework && bun install
bun src/cli/main.ts create ../my-extension --template basic   # or: command, memo
cd ../my-extension && bun install && bun test
```

The [Quick start](quick-start) page walks through building, checking and running the result in Dupin.
