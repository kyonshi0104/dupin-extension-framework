import type { Accessory, Action, ActionEffect, CatalogueItem, ItemsResult, Metadata } from 'dupin'
import { defineAction, defineCatalog, defineExtension, definePreferences, hide, toast } from '@dupin/framework'
import type { DupinSDK } from '@dupin/framework'

interface Status {
  at: number;
  branch: string | null;
  changes: number;
  ahead: number;
  behind: number;
  commit?: number;
  remote?: string;
}

interface State {
  repos: string[];
  status: Record<string, Status>;
}

const EDITORS = {
  'Visual Studio Code': 'com.microsoft.VSCode',
  Cursor: 'com.todesktop.230313mzl4w4u92',
  Zed: 'dev.zed.Zed',
  'Sublime Text': 'com.sublimetext.4',
  Nova: 'com.panic.Nova',
  Xcode: 'com.apple.dt.Xcode',
  Finder: 'com.apple.finder',
};

const TERMINALS = {
  Terminal: 'com.apple.Terminal',
  Ghostty: 'com.mitchellh.ghostty',
  iTerm: 'com.googlecode.iterm2',
  WezTerm: 'com.github.wez.wezterm',
};

const preferenceDefs = definePreferences({
  editor: { title: 'Open in editor', type: 'select', options: ['Visual Studio Code', 'Cursor', 'Zed', 'Sublime Text', 'Nova', 'Xcode', 'Finder'], default: 'Visual Studio Code' },
  terminal: { title: 'Open in terminal', type: 'select', options: ['Terminal', 'Ghostty', 'iTerm', 'WezTerm'], default: 'Terminal' },
  ghq: { title: 'List what ghq lists', type: 'checkbox', default: true },
  scanGhq: { title: 'Look in ~/ghq', type: 'checkbox', default: true },
  scanSrc: { title: 'Look in ~/src', type: 'checkbox', default: true },
  scanDeveloper: { title: 'Look in ~/Developer', type: 'checkbox', default: true },
  scanProjects: { title: 'Look in ~/Projects', type: 'checkbox', default: true },
  depth: { title: 'Folders deep to look', type: 'number', min: 1, max: 4, default: 3 },
  checks: { title: 'Repositories whose Git status is read per refresh', type: 'number', min: 0, max: 32, default: 12 },
})
type Prefs = ReturnType<typeof preferenceDefs.parse>

const ROOTS = [
  { scope: 'ghq', preference: 'scanGhq' },
  { scope: 'src', preference: 'scanSrc' },
  { scope: 'developer', preference: 'scanDeveloper' },
  { scope: 'projects', preference: 'scanProjects' },
] as const;

const STATE_KEY = 'state';
const TTL_SECONDS = 300;
const PAGE = 500;
const REQUEST_BUDGET = 240;
const FIXED_REQUESTS = 8;
const GIT_READS = 3;
const CONCURRENT_COMMANDS = 4;
const GIT_READ_DEADLINE_MS = 1200;
const SKIPPED = new Set(['node_modules', 'Library', 'vendor']);

async function items(sdk: DupinSDK, ctx: { cursor: string | null; reason: string; preferences: Prefs }): Promise<ItemsResult> {
  const preferences = ctx.preferences;
  if (ctx.reason === 'more') {
    const state = await load(sdk);
    return page(state, Number(ctx.cursor ?? 0));
  }
  const started = Date.now();
  const known = await load(sdk);
  const checks = Math.max(0, Math.min(32, Math.floor(preferences.checks)));
  const repos = await discover(sdk, preferences, REQUEST_BUDGET - FIXED_REQUESTS - GIT_READS * checks);
  const status: Record<string, Status> = {};
  for (const path of repos) {
    const kept = known.status[path];
    if (kept) status[path] = kept;
  }
  await check(sdk, repos, status, checks, started);
  const state = { repos: order(repos, status), status };
  await save(sdk, state);
  return page(state, 0);
}

function page(state: State, offset: number): ItemsResult {
  const rows = state.repos
    .slice(offset, offset + PAGE)
    .map((path) => row(path, state.status[path]));
  const next = offset + PAGE;
  const rest = next < state.repos.length ? { more: true, cursor: String(next) } : {};
  if (offset > 0) return { type: 'update', append: rows, ttl: TTL_SECONDS, ...rest };
  return { items: rows, ttl: TTL_SECONDS, ...rest };
}

async function discover(sdk: DupinSDK, preferences: Prefs, allowance: number): Promise<string[]> {
  const found = new Set<string>();
  if (preferences.ghq) {
    for (const path of await ghq(sdk)) found.add(path);
  }
  let listings = 0;
  for (const root of ROOTS) {
    if (!preferences[root.preference]) continue;
    const scanned = await scan(sdk, root.scope, preferences.depth, allowance - listings);
    listings += scanned.listings;
    for (const path of scanned.repos) found.add(path);
  }
  return [...found];
}

async function ghq(sdk: DupinSDK): Promise<string[]> {
  const result = await quietly(sdk, () => sdk.exec.run('ghq-list'));
  if (!result || result.code !== 0 || !result.stdout) return [];
  const lines = result.stdout.split('\n');
  if (result.truncated) lines.pop();
  return lines.map((line) => line.trim()).filter(isAbsolute);
}

async function scan(
    sdk: DupinSDK,
  scope: string,
  depth: number,
  allowance: number,
): Promise<{ repos: string[]; listings: number }> {
  const repos: string[] = [];
  if (allowance <= 0) return { repos, listings: 0 };
  const root = await quietly(sdk, () => sdk.files.root(scope));
  if (!root || !isAbsolute(root)) return { repos, listings: 0 };
  let listings = 0;
  let level = [''];
  for (let current = 0; current <= depth && level.length > 0; current += 1) {
    const next: string[] = [];
    for (const relative of level) {
      if (listings >= allowance) return { repos, listings };
      listings += 1;
      const entries = await quietly(sdk, () => sdk.files.list(scope, relative, { limit: 1000 }));
      if (!entries) continue;
      if (relative && entries.some((entry) => entry.name === '.git')) {
        repos.push(`${root}/${relative}`);
        continue;
      }
      if (current === depth) continue;
      for (const entry of entries) {
        if (entry.kind !== 'directory' || entry.name.startsWith('.') || SKIPPED.has(entry.name)) {
          continue;
        }
        next.push(relative ? `${relative}/${entry.name}` : entry.name);
      }
    }
    level = next;
  }
  return { repos, listings };
}

async function check(
    sdk: DupinSDK,
  repos: string[],
  status: Record<string, Status>,
  count: number,
  started: number,
): Promise<void> {
  const due = [...repos]
    .sort((a, b) => (status[a]?.at ?? 0) - (status[b]?.at ?? 0))
    .slice(0, Math.max(0, count));
  for (let index = 0; index < due.length; index += CONCURRENT_COMMANDS) {
    if (Date.now() - started > GIT_READ_DEADLINE_MS) return;
    const batch = due.slice(index, index + CONCURRENT_COMMANDS);
    const read = await Promise.all(batch.map((path) => readStatus(sdk, path, status[path])));
    batch.forEach((path, at) => {
      const fresh = read[at];
      if (fresh) status[path] = fresh;
    });
  }
}

async function readStatus(sdk: DupinSDK, path: string, previous: Status | undefined): Promise<Status | undefined> {
  const result = await quietly(sdk, () => sdk.exec.run('git-status', { path }));
  if (!result || result.code !== 0 || result.stdout === undefined) return undefined;
  const status: Status = { ...parseStatus(result.stdout), at: Date.now() };
  const commit = await quietly(sdk, () => sdk.exec.run('git-last-commit', { path }));
  const seconds = Number(commit?.code === 0 ? commit.stdout?.trim() : NaN);
  if (Number.isFinite(seconds) && seconds > 0) status.commit = seconds * 1000;
  else if (previous?.commit) status.commit = previous.commit;
  const remote = await quietly(sdk, () => sdk.exec.run('git-remote', { path }));
  const url = remote?.code === 0 ? withoutCredentials(remote.stdout?.trim() ?? '') : undefined;
  if (url) status.remote = url;
  return status;
}

function parseStatus(output: string): Omit<Status, 'at'> {
  const parsed: Omit<Status, 'at'> = { branch: null, changes: 0, ahead: 0, behind: 0 };
  for (const line of output.split('\n')) {
    if (!line) continue;
    if (line.startsWith('# branch.head ')) {
      const head = line.slice('# branch.head '.length);
      parsed.branch = head === '(detached)' ? null : head;
    } else if (line.startsWith('# branch.ab ')) {
      const [ahead, behind] = line.slice('# branch.ab '.length).split(' ');
      parsed.ahead = Math.abs(Number(ahead)) || 0;
      parsed.behind = Math.abs(Number(behind)) || 0;
    } else if (!line.startsWith('#')) {
      parsed.changes += 1;
    }
  }
  return parsed;
}

function order(repos: string[], status: Record<string, Status>): string[] {
  return [...repos].sort((a, b) => {
    const byCommit = (status[b]?.commit ?? 0) - (status[a]?.commit ?? 0);
    if (byCommit !== 0) return byCommit;
    const byName = basename(a).localeCompare(basename(b));
    return byName !== 0 ? byName : a.localeCompare(b);
  });
}

function origin(path: string, remote: string | undefined): { owner: string; host: string } {
  const parts = path.split('/').filter(Boolean);
  const host = parts.at(-3);
  if (host && /^[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(host)) {
    return { owner: parts.at(-2) ?? '', host };
  }
  const web = remote ? webPage(remote) : undefined;
  if (web) {
    const url = web.slice('https://'.length).split('/');
    return { owner: url.at(-2) ?? '', host: url[0] ?? '' };
  }
  return { owner: parts.at(-2) ?? '', host: '' };
}

function row(path: string, status: Status | undefined): CatalogueItem {
  const name = basename(path);
  const { owner, host } = origin(path, status?.remote);
  const web = status?.remote ? webPage(status.remote) : undefined;
  const actions: Action[] = [
    openEditor.with({ path }),
    openTerminal.with({ path }, { alternate: true }),
    { title: 'Reveal in Finder', reveal: path },
  ];
  if (web) actions.push({ title: `Open on ${siteName(web)}`, open: web });
  actions.push({ title: 'Copy Path', copy: path });
  if (status?.remote) actions.push({ title: 'Copy Remote URL', copy: status.remote });
  const keywords = [...new Set([owner && `${owner}/${name}`, owner, host])]
    .filter((word): word is string => Boolean(word) && bytes(word) <= 64 && word !== name)
    .slice(0, 16);
  const item: CatalogueItem = {
    id: `r${hash(path)}`,
    title: fit(name, 512),
    subtitle: fit([owner, host].filter(Boolean).join(' · ') || parent(path), 2048),
    keywords,
    actions,
    detail: { metadata: metadata(path, status) },
  };
  if (status?.commit) item.time = status.commit;
  const accessories = tags(status);
  if (accessories.length > 0) item.accessories = accessories;
  return item;
}

function tags(status: Status | undefined): Accessory[] {
  if (!status) return [];
  const tags: Accessory[] = [];
  const drift = [status.ahead && `↑${status.ahead}`, status.behind && `↓${status.behind}`]
    .filter(Boolean)
    .join(' ');
  tags.push({ tag: fit([status.branch ?? 'detached', drift].filter(Boolean).join(' '), 64) });
  if (status.changes > 0)
    tags.push({ tag: status.changes === 1 ? '1 change' : `${status.changes} changes` });
  tags.push({ freshness: status.at });
  return tags;
}

function metadata(path: string, status: Status | undefined): Metadata[] {
  const entries: Metadata[] = [{ label: 'Path', text: fit(path, 512) }];
  if (!status) {
    entries.push({ label: 'Status', text: 'Git hasn’t been read for it yet' });
    return entries;
  }
  entries.push({ label: 'Branch', text: fit(status.branch ?? 'Detached HEAD', 512) });
  entries.push({
    label: 'Working tree',
    text:
      status.changes === 0
        ? 'Clean'
        : status.changes === 1
          ? '1 changed file'
          : `${status.changes} changed files`,
  });
  if (status.ahead || status.behind) {
    entries.push({ label: 'Upstream', text: `${status.ahead} ahead, ${status.behind} behind` });
  }
  if (status.commit) entries.push({ label: 'Last commit', text: date(status.commit) });
  if (status.remote) entries.push({ label: 'Remote', text: fit(status.remote, 512) });
  entries.push({ label: 'Checked', text: date(status.at) });
  return entries;
}

function withoutCredentials(remote: string): string | undefined {
  if (!remote || /[\s\u0000-\u001f\u007f]/u.test(remote)) return undefined;
  const url = /^(https?|ssh|git):\/\/(?:([^@/]*)@)?([^/]+)(\/.*)?$/iu.exec(remote);
  if (url) {
    const [, scheme = '', user, host, rest] = url;
    const keptUser = scheme.toLowerCase() === 'ssh' && user ? `${user.split(':')[0]}@` : '';
    return `${scheme}://${keptUser}${host}${rest ?? ''}`;
  }
  if (/^[a-z0-9._-]+@[a-z0-9.-]+:[^/].*$/iu.test(remote)) return remote;
  return undefined;
}

function webPage(remote: string): string | undefined {
  let host: string;
  let path: string;
  const url = /^(?:https?|ssh|git):\/\/(?:[^@/]*@)?([^/:]+)(?::\d+)?\/(.+)$/iu.exec(remote);
  const scp = /^[^@/]+@([^:/]+):(.+)$/u.exec(remote);
  if (url) [, host = '', path = ''] = url;
  else if (scp) [, host = '', path = ''] = scp;
  else return undefined;
  host = host.toLowerCase();
  path = path.replace(/\.git\/?$/u, '').replace(/\/+$/u, '');
  if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/u.test(host)) return undefined;
  const parts = path.split('/');
  if (
    parts.length < 2 ||
    parts.some((part) => !/^[A-Za-z0-9._~-]+$/u.test(part) || part === '.' || part === '..')
  ) {
    return undefined;
  }
  return `https://${host}/${parts.join('/')}`;
}

function siteName(web: string): string {
  const host = web.slice('https://'.length).split('/')[0] ?? '';
  if (host === 'github.com') return 'GitHub';
  if (host === 'gitlab.com') return 'GitLab';
  if (host === 'bitbucket.org') return 'Bitbucket';
  if (host === 'codeberg.org') return 'Codeberg';
  return host;
}

const target = { path: { type: 'string', required: true } } as const

const openEditor = defineAction({
  name: 'openEditor',
  title: 'Open in Editor',
  input: target,
  async run({ input, prefs, sdk }) {
    const title = preferenceDefs.parse(prefs).editor
    return openIn(sdk, input, EDITORS[title], title)
  },
})

const openTerminal = defineAction({
  name: 'openTerminal',
  title: 'Open in Terminal',
  input: target,
  async run({ input, prefs, sdk }) {
    const title = preferenceDefs.parse(prefs).terminal
    return openIn(sdk, input, TERMINALS[title], title)
  },
})

async function openIn(sdk: DupinSDK, data: { path: string }, bundle: string, title: string): Promise<ActionEffect> {
  const path = data.path
  if (!isAbsolute(path)) {
    return toast('That isn’t a repository Dupin listed')
  }
  const state = await load(sdk);
  if (!state.repos.includes(path)) {
    return toast('That repository is no longer listed; type repo again')
  }
  const result = await sdk.exec.run('open-app', { app: bundle, path });
  if (result.code === 0) return hide()
  return toast(`Couldn’t open it in ${title}; choose another in Settings → Extensions → Repositories`)
}

async function load(sdk: DupinSDK): Promise<State> {
  const record = await quietly(sdk, async () => {
    const { records } = await sdk.storage.list({ limit: 1 });
    return records[0];
  });
  const data = record?.data as unknown as State | undefined;
  if (
    !data ||
    !Array.isArray(data.repos) ||
    typeof data.status !== 'object' ||
    data.status === null
  ) {
    return { repos: [], status: {} };
  }
  return data;
}

async function save(sdk: DupinSDK, state: State): Promise<void> {
  await quietly(sdk, () =>
    sdk.storage.put(state as unknown as Parameters<typeof sdk.storage.put>[0], { key: STATE_KEY }),
  );
}

async function quietly<T>(sdk: DupinSDK, run: () => Promise<T>): Promise<T | undefined> {
  try {
    return await run();
  } catch (error) {
    if (error instanceof sdk.DupinError) return undefined;
    throw error;
  }
}

function isAbsolute(path: string): boolean {
  return (
    path.startsWith('/') &&
    !/[\u0000-\u001f\u007f]/u.test(path) &&
    !path.split('/').some((part) => part === '.' || part === '..')
  );
}

function basename(path: string): string {
  return path.split('/').filter(Boolean).at(-1) ?? path;
}

function parent(path: string): string {
  return path.split('/').filter(Boolean).at(-2) ?? '';
}

function utf8(text: string): number[] {
  const out: number[] = [];
  for (const char of text) {
    let code = char.codePointAt(0) ?? 0xfffd;
    if (code >= 0xd800 && code <= 0xdfff) code = 0xfffd;
    if (code < 0x80) out.push(code);
    else if (code < 0x800) out.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
    else if (code < 0x10000)
      out.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
    else {
      out.push(
        0xf0 | (code >> 18),
        0x80 | ((code >> 12) & 0x3f),
        0x80 | ((code >> 6) & 0x3f),
        0x80 | (code & 0x3f),
      );
    }
  }
  return out;
}

function bytes(text: string): number {
  return utf8(text).length;
}

function fit(text: string, limit: number): string {
  if (bytes(text) <= limit) return text;
  let cut = text;
  while (bytes(`${cut}…`) > limit) cut = cut.slice(0, -1);
  return `${cut}…`;
}

function hash(text: string): string {
  const fnv1a = (seed: number) => {
    let value = seed;
    for (const byte of utf8(text)) value = Math.imul(value ^ byte, 0x01000193);
    return (value >>> 0).toString(16).padStart(8, '0');
  };
  return fnv1a(0x811c9dc5) + fnv1a(0x050c5d1f);
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function two(value: number): string {
  return String(value).padStart(2, '0');
}

function date(ms: number): string {
  const when = new Date(ms);
  return `${when.getDate()} ${MONTHS[when.getMonth()]} ${when.getFullYear()}, ${two(when.getHours())}:${two(when.getMinutes())}`;
}

export default defineExtension({
  name: 'repo',
  preferences: preferenceDefs,
  actions: [openEditor, openTerminal],
  catalog: defineCatalog(({ sdk, cursor, reason, prefs }) => items(sdk, { cursor, reason, preferences: preferenceDefs.parse(prefs) })),
})
