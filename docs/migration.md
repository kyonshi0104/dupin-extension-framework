# Migrating a raw-SDK extension

The framework is additive: an extension may adopt it piece by piece, and `native` keeps raw exports working.

1. Keep your `package.json` manifest as is. Add `"source": "src/extension.ts"` and point `dupin.main` at `dist/main.js`.
2. Move `search(query, ctx)` into `defineExtension({ search({ query, limit }) {} })`.
3. Replace stringly-typed `run: 'name', data: {…}` rows with `defineAction` + `.with()`; drop the entries of your `actions` export.
4. Replace `push: { view, state }` + `views` entries with `defineView` / `defineForm`.
5. Reading `ctx.preferences` by hand → `definePreferences` and `prefs`.
6. Entry: name the source `src/extension.ts` with a default-exported `defineExtension()` and `dupin-fw build` generates the exports; any other file name is bundled as your own entry, which calls `createAdapter(extension, { host })`.
7. Anything not yet covered (events, filters): pass it through `native: { events, filters }`.
8. Run `dupin-fw check` and `dupin ext test`.

To leave the framework, build once and commit the generated `dist/main.js` as your new `main.js`; it is plain SDK code.

A worked set of eight real ports, with measurements, is in [migration-report.md](migration-report.md).
