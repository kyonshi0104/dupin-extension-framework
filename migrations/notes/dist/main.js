// migrations/notes/src/main.ts
import * as host from "dupin";

// src/core/extension.ts
function defineExtension(definition) {
  return definition;
}
// src/core/errors.ts
class FrameworkError extends Error {
  code;
  details;
  constructor(code, message, details = {}, options) {
    super(`[${code}] ${message}`, options);
    this.name = "FrameworkError";
    this.code = code;
    this.details = details;
  }
  get userMessage() {
    return this.message.replace(/^\[[A-Z_]+\] /, "");
  }
}
// src/core/utf8.ts
function byteLength(text) {
  let bytes = 0;
  for (let i = 0;i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code < 128)
      bytes += 1;
    else if (code < 2048)
      bytes += 2;
    else if (code >= 55296 && code <= 56319 && i + 1 < text.length) {
      bytes += 4;
      i++;
    } else
      bytes += 3;
  }
  return bytes;
}

// src/schema/index.ts
function parseInput(schema, raw, id) {
  const data = raw === null || raw === undefined ? {} : raw;
  if (typeof data !== "object" || Array.isArray(data)) {
    throw new FrameworkError("INVALID_PAYLOAD", `payload of "${id}" must be an object`, { id });
  }
  const source = data;
  const out = {};
  for (const key of Object.keys(source)) {
    if (!(key in schema)) {
      throw new FrameworkError("INVALID_PAYLOAD", `unknown field "${key}" in payload of "${id}"`, { id });
    }
  }
  for (const [key, spec] of Object.entries(schema)) {
    let value = source[key];
    if (value === undefined || value === null) {
      if (spec.default !== undefined)
        value = spec.default;
      else if (spec.required) {
        throw new FrameworkError("MISSING_ARGUMENT", `"${key}" is required for "${id}"`, { id });
      } else
        continue;
    }
    if (typeof value !== spec.type || spec.type === "number" && !Number.isFinite(value)) {
      throw new FrameworkError("INVALID_PAYLOAD", `"${key}" of "${id}" must be ${spec.type}`, { id });
    }
    out[key] = value;
  }
  return out;
}

// src/action/define.ts
var NAME = /^[A-Za-z0-9_$]{1,64}$/;
var DATA_LIMIT = 4096;
function assertName(name, what) {
  if (!NAME.test(name)) {
    throw new FrameworkError("INVALID_ARGUMENT", `${what} name "${name}" must match ${NAME}`, { id: name });
  }
}
function assertSize(value, bytes, id) {
  if (byteLength(JSON.stringify(value)) > bytes) {
    throw new FrameworkError("INVALID_PAYLOAD", `payload of "${id}" exceeds ${bytes} bytes`, { id });
  }
}
function defineAction(options) {
  assertName(options.name, "action");
  const schema = options.input ?? {};
  return {
    name: options.name,
    title: options.title,
    schema,
    with(payload, extra = {}) {
      const data = parseInput(schema, payload, options.name);
      assertSize(data, DATA_LIMIT, options.name);
      const empty = Object.keys(schema).length === 0;
      return { title: extra.title ?? options.title, run: options.name, ...empty ? {} : { data }, ...extra };
    },
    invoke(data, ctx, env) {
      return options.run({ input: parseInput(schema, data, options.name), ctx, ...env });
    }
  };
}
// src/command/parser.ts
function coerce(name, spec, text) {
  let value = text;
  if (spec.type === "number") {
    value = text.trim() === "" ? Number.NaN : Number(text);
    if (!Number.isFinite(value)) {
      return { error: { code: "INVALID_ARGUMENT", arg: name, message: `"${name}" must be a number` } };
    }
  } else if (spec.type === "boolean") {
    if (/^(true|yes|on|1)$/iu.test(text))
      value = true;
    else if (/^(false|no|off|0)$/iu.test(text))
      value = false;
    else
      return { error: { code: "INVALID_ARGUMENT", arg: name, message: `"${name}" must be true or false` } };
  }
  const message = spec.validate?.(value);
  if (message)
    return { error: { code: "INVALID_ARGUMENT", arg: name, message } };
  return { value };
}
function parseArgs(schema, tokens, trailingSpace = true) {
  const entries = Object.entries(schema);
  const positionals = entries.filter(([, s]) => s.positional);
  const shorts = new Map(entries.filter(([, s]) => s.short).map(([n, s]) => [s.short, n]));
  const values = {};
  const errors = [];
  const restWords = [];
  let restName;
  let positionalIndex = 0;
  let waitingFor;
  let optionsEnded = false;
  const assign = (name, text) => {
    const spec = schema[name];
    const result = coerce(name, spec, text);
    if (result.error)
      errors.push(result.error);
    else
      values[name] = result.value;
  };
  for (let i = 0;i < tokens.length; i++) {
    const token = tokens[i];
    const isLast = i === tokens.length - 1;
    const word = token.value;
    if (!optionsEnded && !token.quoted && word === "--") {
      optionsEnded = true;
      continue;
    }
    if (!optionsEnded && !token.quoted && /^--?[^\d\s-]/u.test(word)) {
      const long = word.startsWith("--");
      const [rawName, inline] = splitOnce(long ? word.slice(2) : word.slice(1), "=");
      const name = long ? rawName : shorts.get(rawName);
      const spec = name === undefined ? undefined : schema[name];
      if (!name || !spec) {
        const typing = isLast && !trailingSpace && inline === undefined;
        const known = long && entries.some(([n]) => n.startsWith(rawName));
        if (typing && (known || rawName === "")) {
          waitingFor = long ? entries.find(([n]) => n.startsWith(rawName))[0] : undefined;
          continue;
        }
        errors.push({ code: "INVALID_ARGUMENT", message: `unknown option "${word}"` });
        continue;
      }
      if (spec.type === "boolean" && inline === undefined) {
        values[name] = true;
      } else if (inline !== undefined) {
        assign(name, inline);
      } else {
        const next = tokens[i + 1];
        if (next) {
          assign(name, next.value);
          i++;
        } else
          waitingFor = name;
      }
      continue;
    }
    const target = positionals[positionalIndex];
    if (!target) {
      errors.push({ code: "INVALID_ARGUMENT", message: `unexpected argument "${word}"` });
      continue;
    }
    const [name, spec] = target;
    if (spec.rest) {
      restName = name;
      restWords.push(word);
    } else {
      assign(name, word);
      positionalIndex++;
    }
  }
  if (restName !== undefined)
    assign(restName, restWords.join(" "));
  if (errors.length)
    return { status: "invalid", errors };
  const missing = [];
  if (waitingFor !== undefined)
    missing.push(waitingFor);
  for (const [name, spec] of entries) {
    if (values[name] !== undefined || name === waitingFor)
      continue;
    if (spec.default !== undefined)
      values[name] = spec.default;
    else if (spec.required)
      missing.push(name);
  }
  if (missing.length)
    return { status: "incomplete", partial: values, missing };
  return { status: "valid", values };
}
function splitOnce(text, sep) {
  const at = text.indexOf(sep);
  return at < 0 ? [text, undefined] : [text.slice(0, at), text.slice(at + 1)];
}
// src/command/tokenizer.ts
var isSpace = (ch) => /\s/u.test(ch);
function tokenize(input) {
  const tokens = [];
  let value = "";
  let start = -1;
  let quote = null;
  let quoted = false;
  let unclosedQuote = false;
  const chars = Array.from(input);
  let offset = 0;
  let index = 0;
  const flush = (end) => {
    if (start >= 0)
      tokens.push({ value, start, end, quoted });
    value = "";
    start = -1;
    quoted = false;
  };
  for (;index < chars.length; index++) {
    const ch = chars[index];
    const width = ch.length;
    if (quote) {
      if (ch === quote)
        quote = null;
      else if (ch === "\\" && quote === '"' && index + 1 < chars.length) {
        value += chars[++index];
        offset += chars[index].length;
      } else
        value += ch;
    } else if (ch === '"' || ch === "'") {
      if (start < 0)
        start = offset;
      quote = ch;
      quoted = true;
    } else if (ch === "\\" && index + 1 < chars.length) {
      if (start < 0)
        start = offset;
      value += chars[++index];
      offset += chars[index].length;
    } else if (isSpace(ch)) {
      flush(offset);
    } else {
      if (start < 0)
        start = offset;
      value += ch;
    }
    offset += width;
  }
  if (quote)
    unclosedQuote = true;
  flush(offset);
  const last = chars[chars.length - 1];
  return { tokens, trailingSpace: last !== undefined && isSpace(last) && !quote, unclosedQuote };
}
// src/view/define.ts
var STATE_LIMIT = 16384;
function defineView(options) {
  assertName(options.name, "view");
  const schema = options.input ?? {};
  const state = (input) => {
    const data = parseInput(schema, input, options.name);
    assertSize(data, STATE_LIMIT, options.name);
    return data;
  };
  const push = (input, extra = {}) => ({
    title: extra.title ?? `Open ${options.name}`,
    push: { view: options.name, state: state(input) },
    ...extra.alternate && { alternate: true }
  });
  return {
    name: options.name,
    schema,
    push,
    open: push,
    effect: (input, extra = {}) => ({
      type: "push",
      view: options.name,
      state: state(input),
      ...extra.title && { title: extra.title },
      ...extra.toast && { toast: extra.toast }
    }),
    render(ctx, env) {
      return options.render({ input: parseInput(schema, ctx.state, options.name), ctx, ...env });
    }
  };
}
// src/middleware/index.ts
function runMiddleware(middleware, ctx, final) {
  let last = -1;
  const dispatch = async (index) => {
    if (index <= last)
      throw new Error("next() called more than once");
    last = index;
    const current = middleware[index];
    return current ? current(ctx, () => dispatch(index + 1)) : final();
  };
  return dispatch(0);
}
// src/ui/index.ts
function limit(field, value, bytes, oneLine = false) {
  if (value === undefined)
    return;
  if (byteLength(value) > bytes)
    throw new RangeError(`row.${field} exceeds ${bytes} bytes`);
  if (oneLine && /[\r\n]/.test(value))
    throw new RangeError(`row.${field} must be a single line`);
}
function row(item) {
  limit("title", item.title, 512, true);
  limit("subtitle", item.subtitle, 2048);
  limit("id", item.id, 128);
  if (item.actions && item.actions.length > 8)
    throw new RangeError("row.actions exceeds 8 entries");
  return item;
}
var action = {
  copy: (text, title = "Copy") => ({ title, copy: text }),
  paste: (text, title = "Paste") => ({ title, paste: text }),
  open: (url, title = "Open") => ({ title, open: url }),
  reveal: (path, title = "Reveal in Finder") => ({ title, reveal: path })
};
var pop = (toastText) => toastText === undefined ? { type: "pop" } : { type: "pop", toast: toastText };
// src/action/registry.ts
function collectActions(defs) {
  const out = new Map;
  for (const def of defs) {
    if (out.has(def.name)) {
      throw new FrameworkError("DUPLICATE_ACTION", `action "${def.name}" is registered twice`, { id: def.name });
    }
    out.set(def.name, def);
  }
  return out;
}

// src/command/router.ts
function route(commands, input) {
  const { tokens, trailingSpace } = input;
  if (tokens.length === 0)
    return { kind: "empty" };
  let level = commands;
  let command;
  const path = [];
  let index = 0;
  for (;index < tokens.length; index++) {
    const exact = level.find((c) => c.name === tokens[index].value);
    if (!exact)
      break;
    command = exact;
    path.push(exact.name);
    level = exact.commands ?? [];
  }
  const rest = tokens.slice(index);
  const typingLast = rest.length === 1 && !trailingSpace;
  if (typingLast) {
    const prefix = rest[0].value;
    const candidates = level.filter((c) => c.name.startsWith(prefix));
    if (candidates.length)
      return { kind: "partial", prefix, candidates, ...command && { parent: command } };
  }
  if (!command)
    return { kind: "unknown", word: tokens[0].value };
  return { kind: "found", command, path, rest };
}

// src/adapter/index.ts
var noHost = new Proxy({}, {
  get(_, key) {
    throw new FrameworkError("UNSUPPORTED_API", `host service "${String(key)}" is unavailable`, {
      hint: "pass `{ host }` (import * as host from 'dupin') to createAdapter"
    });
  }
});
var errorRows = (error) => [
  row({ title: error.userMessage.slice(0, 200), ...error.details.hint && { subtitle: error.details.hint } })
];
var commandRow = (path, c) => row({ title: [...path, c.name].join(" "), ...c.description && { subtitle: c.description } });
function createAdapter(extension, options = {}) {
  const sdk = options.host ?? noHost;
  const plugins = extension.plugins ?? [];
  const middleware = [];
  const pluginActions = [];
  for (const plugin of plugins) {
    plugin.setup?.({ use: (m) => middleware.push(m), addAction: (a) => pluginActions.push(a) });
  }
  middleware.push(...extension.middleware ?? []);
  const extras = (prefs, query) => Object.assign({}, ...plugins.map((p) => p.context?.({ query, prefs, sdk }) ?? {}));
  const wrap = (kind, name, query, prefs, run) => middleware.length ? runMiddleware(middleware, { kind, name, query, prefs, sdk, vars: {} }, run) : Promise.resolve().then(run);
  const storageFor = () => extension.storage ? extension.storage.use(sdk.storage) : undefined;
  const registered = collectActions([
    ...extension.actions ?? [],
    ...pluginActions,
    ...(extension.forms ?? []).map((f) => ({ name: f.submitName, invoke: (d, c, e) => f.submit(d, c, e) }))
  ]);
  const viewTable = new Map;
  for (const v of [...extension.views ?? [], ...extension.forms ?? []]) {
    if (viewTable.has(v.name))
      throw new FrameworkError("DUPLICATE_ACTION", `view "${v.name}" is registered twice`, { id: v.name });
    viewTable.set(v.name, (c, e) => v.render(c, e));
  }
  const commands = extension.commands ?? [];
  async function dispatchSearch(rawQuery, ctx) {
    const query = rawQuery.trim();
    const base = { ...ctx, query, rawQuery, sdk };
    const free = async () => {
      const rawPrefs = ctx.preferences ?? {};
      const args = {
        ...base,
        prefs: extension.preferences ? extension.preferences.parse(rawPrefs) : rawPrefs,
        storage: storageFor(),
        ...extras(rawPrefs, query)
      };
      return wrap("search", "search", query, rawPrefs, () => extension.search(args));
    };
    if (!commands.length)
      return extension.search ? free() : [];
    const rawPrefs = ctx.preferences ?? {};
    const tokenized = tokenize(rawQuery);
    const r = route(commands, tokenized);
    switch (r.kind) {
      case "empty": {
        const rows = commands.map((c) => commandRow([], c));
        return extension.search ? [...rows, ...await free()] : rows;
      }
      case "partial":
        return r.candidates.map((c) => commandRow(r.parent ? [r.parent.name] : [], c));
      case "unknown":
        if (extension.search)
          return free();
        return [
          ...errorRows(new FrameworkError("COMMAND_NOT_FOUND", `Unknown command "${r.word}"`, { hint: "try one of the commands below" })),
          ...commands.map((c) => commandRow([], c))
        ];
      case "found": {
        const { command, path, rest } = r;
        const parsed = parseArgs(command.args, rest, tokenized.trailingSpace);
        const common = { ...base, path, prefs: rawPrefs, ...extras(rawPrefs, query) };
        const name = path.join(" ");
        if (parsed.status === "invalid") {
          return parsed.errors.map((e) => row({ title: e.message, subtitle: `${name}${e.arg ? ` --${e.arg}` : ""}` }));
        }
        const sub = command.commands ?? [];
        if (parsed.status === "incomplete") {
          if (sub.length && rest.length === 0)
            return sub.map((c) => commandRow(path, c));
          if (command.suggest) {
            return wrap("search", name, query, rawPrefs, () => command.suggest({ ...common, missing: parsed.missing, partial: parsed.partial }));
          }
          return [row({ title: `${name} <${parsed.missing[0]}>`, ...command.description && { subtitle: command.description } })];
        }
        if (!command.search)
          return sub.map((c) => commandRow(path, c));
        return wrap("search", name, query, rawPrefs, () => command.search({ ...common, values: parsed.values }));
      }
    }
  }
  const search = async (rawQuery, ctx) => {
    try {
      return await dispatchSearch(rawQuery, ctx);
    } catch (error) {
      if (error instanceof FrameworkError)
        return errorRows(error);
      throw error;
    }
  };
  const actions = {};
  for (const [name, handler] of registered) {
    actions[name] = async (data, ctx) => {
      const prefs = ctx.preferences;
      try {
        return await wrap("action", name, ctx.query, prefs, () => handler.invoke(data, ctx, { sdk, prefs }));
      } catch (error) {
        if (error instanceof FrameworkError)
          return { type: "toast", text: error.userMessage.slice(0, 500) };
        throw error;
      }
    };
  }
  const views = {};
  for (const [name, render] of viewTable) {
    views[name] = async (ctx) => {
      try {
        return await wrap("view", name, ctx.query, ctx.preferences, () => render(ctx, { sdk, prefs: ctx.preferences }));
      } catch (error) {
        if (error instanceof FrameworkError)
          return errorRows(error);
        throw error;
      }
    };
  }
  const catalog = extension.catalog;
  const items = catalog ? (ctx) => wrap("items", "items", "", ctx.preferences, () => catalog.load({ cursor: ctx.cursor, reason: ctx.reason, prefs: ctx.preferences, sdk })) : undefined;
  const native = extension.native ?? {};
  const hasSearch = Boolean(extension.search) || commands.length > 0;
  return {
    ...hasSearch && { search },
    ...(items || native.items) && { items: native.items ?? items },
    ...(registered.size > 0 || native.actions) && { actions: { ...actions, ...native.actions } },
    ...(viewTable.size > 0 || native.views) && { views: { ...views, ...native.views } },
    ...native.events && { events: native.events },
    ...native.filters && { filters: native.filters }
  };
}
// migrations/notes/src/extension.ts
var LABELS = [
  { value: "none", title: "None" },
  { value: "home", title: "Home" },
  { value: "work", title: "Work" },
  { value: "errands", title: "Errands" }
];
var asStored = (record) => record;
var read = defineView({
  name: "note",
  input: { id: { type: "string" } },
  async render({ input, sdk }) {
    const stored = input.id ? await sdk.storage.get(input.id) : undefined;
    if (!stored)
      return { type: "list", items: [], emptyText: "This note was deleted." };
    const { id, createdAt, data: note } = asStored(stored);
    return {
      type: "detail",
      title: note.title,
      markdown: note.body,
      metadata: [
        { label: "Created", text: createdAt.slice(0, 10) },
        { label: "Pinned", text: note.pinned ? "Yes" : "No" }
      ],
      actions: [
        edit.push({ id }, { title: "Edit" }),
        ...note.body ? [action.copy(note.body, "Copy Text")] : [],
        remove.with({ id }, { confirm: "Delete this note?" })
      ]
    };
  }
});
var edit = defineView({
  name: "edit",
  input: { id: { type: "string" }, title: { type: "string" } },
  async render({ input, sdk }) {
    const stored = input.id ? await sdk.storage.get(input.id) : undefined;
    const note = stored ? asStored(stored).data : { title: input.title ?? "", body: "", pinned: false, label: "none" };
    return {
      type: "form",
      title: stored ? "Edit Note" : "New Note",
      submit: save.name,
      submitTitle: "Save",
      fields: [
        { type: "text", id: "title", title: "Title", required: true, default: note.title, placeholder: "What is it about?" },
        { type: "textarea", id: "body", title: "Note", default: note.body },
        { type: "checkbox", id: "pinned", title: "Pinned", default: note.pinned },
        { type: "select", id: "label", title: "Label", options: LABELS, default: note.label }
      ]
    };
  }
});
var save = defineAction({
  name: "save",
  title: "Save",
  input: {
    title: { type: "string", required: true },
    body: { type: "string", default: "" },
    pinned: { type: "boolean", default: false },
    label: { type: "string", default: "none" }
  },
  async run({ input, ctx, sdk }) {
    const all = (await sdk.storage.list({ limit: 200 })).records.map(asStored);
    const id = ctx.state?.id;
    const editing = all.find((note) => note.id === id);
    const title = input.title.trim();
    if (all.some((n) => n.id !== id && n.data.title.toLowerCase() === title.toLowerCase())) {
      return { type: "fieldErrors", errors: { title: "Another note has this title" } };
    }
    let key = editing?.data.key ?? `note-${Date.now().toString(36)}-${all.length}`;
    while (!editing && all.some((n) => n.data.key === key))
      key += "+";
    await sdk.storage.put({ key, title, body: input.body, pinned: input.pinned, label: input.label }, { key });
    return pop(editing ? "Saved" : "Note added");
  }
});
var remove = defineAction({
  name: "remove",
  title: "Delete",
  input: { id: { type: "string", required: true } },
  async run({ input, sdk }) {
    await sdk.storage.delete(input.id);
    return pop("Deleted");
  }
});
var extension_default = defineExtension({
  name: "notes",
  views: [read, edit],
  actions: [save, remove],
  async search({ query, sdk }) {
    const words = query.toLowerCase().split(/\s+/u).filter(Boolean);
    const found = (await sdk.storage.list({ limit: 200 })).records.map(asStored).filter(({ data }) => words.every((w) => `${data.title}
${data.body}`.toLowerCase().includes(w))).sort((a, b) => Number(b.data.pinned) - Number(a.data.pinned));
    const sections = [];
    if (found.length) {
      sections.push({
        title: "Notes",
        items: found.map(({ id, data }) => {
          const accessories = [];
          if (data.pinned)
            accessories.push({ tag: "Pinned" });
          const label = LABELS.find((o) => o.value === data.label);
          if (label && label.value !== "none")
            accessories.push({ text: label.title });
          return row({
            id,
            title: data.title,
            subtitle: data.body.split(`
`)[0] ?? "",
            accessories,
            actions: [read.push({ id }, { title: "Read" }), edit.push({ id }, { title: "Edit" })]
          });
        })
      });
    }
    sections.push({
      title: "New",
      items: [
        row({
          id: "new",
          title: query ? `New note “${query}”` : "New note",
          actions: [edit.push({ title: query }, { title: "Write" })]
        })
      ]
    });
    return { sections };
  }
});

// migrations/notes/src/main.ts
var adapter = createAdapter(extension_default, { host });
var search = adapter.search;
var actions = adapter.actions;
var views = adapter.views;
export {
  actions,
  search,
  views
};
