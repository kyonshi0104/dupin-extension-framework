import type { HttpResponse, Json, StoredRecord } from 'dupin'
import type { DupinSDK } from '../core/context.ts'

export class MockDupinError extends Error {
  readonly code: string
  constructor(code: string, message: string) {
    super(message)
    this.name = 'DupinError'
    this.code = code
  }
}

export interface HttpReply {
  readonly status?: number
  readonly json?: unknown
  readonly text?: string
  readonly headers?: Record<string, string>
}

export interface MockHostOptions {
  /** Answers by exact URL, or a function for anything else. */
  readonly http?: Record<string, HttpReply> | ((url: string, init?: { method?: string; body?: unknown }) => HttpReply | undefined)
  /** Output of `exec.run`, by profile name or a function. */
  readonly exec?: Record<string, { code?: number; stdout?: string; stderr?: string }> | ((profile: string, inputs?: Record<string, string>) => { code?: number; stdout?: string; stderr?: string } | undefined)
  /** Records already stored, oldest first. */
  readonly storage?: readonly Json[]
}

export interface MockHost {
  readonly sdk: DupinSDK
  readonly requests: { url: string; method: string }[]
  readonly stored: () => StoredRecord[]
  readonly invalidations: () => number
}

/** An in-memory stand-in for the `dupin` module. Unlisted services fail as `unavailable`, as in `dupin ext run`. */
export function createMockHost(options: MockHostOptions = {}): MockHost {
  const records: StoredRecord[] = []
  let counter = 0
  let invalidated = 0
  const requests: MockHost['requests'] = []
  const put = (data: Json, key?: string): StoredRecord => {
    const record = { id: `r${++counter}`, createdAt: new Date(counter * 1000).toISOString(), data, blobs: [], ...(key !== undefined && { key }) } as unknown as StoredRecord & { key?: string }
    if (key !== undefined) {
      const at = records.findIndex((r) => (r as { key?: string }).key === key)
      if (at >= 0) records.splice(at, 1)
    }
    records.push(record)
    return record
  }
  for (const data of options.storage ?? []) put(data)

  const storage = {
    put: async (data: Json, opts?: { key?: string }) => put(data, opts?.key),
    get: async (id: string) => records.find((r) => r.id === id),
    list: async (opts: { before?: string; limit?: number } = {}) => {
      const newest = [...records].reverse()
      const start = opts.before ? newest.findIndex((r) => r.id === opts.before) + 1 : 0
      const limit = Math.min(opts.limit ?? 50, 200)
      const page = newest.slice(start, start + limit)
      const next = start + limit < newest.length ? page.at(-1)?.id : undefined
      return { records: page, ...(next && { next }) }
    },
    readBlob: async () => {
      throw new MockDupinError('not-found', 'no such blob')
    },
    delete: async (id: string) => {
      const at = records.findIndex((r) => r.id === id)
      if (at >= 0) records.splice(at, 1)
      return at >= 0
    },
    clear: async () => void (records.length = 0),
    usage: async () => ({ entries: records.length, bytes: 0, quotaBytes: 1 << 20 }),
  }

  const http = {
    fetch: async (url: string, init?: { method?: string; body?: unknown }): Promise<HttpResponse> => {
      requests.push({ url, method: init?.method ?? 'GET' })
      const reply = typeof options.http === 'function' ? options.http(url, init) : options.http?.[url]
      if (!reply) throw new MockDupinError('unavailable', `no mock reply for ${url}`)
      const status = reply.status ?? 200
      const text = reply.text ?? JSON.stringify(reply.json ?? null)
      return {
        ok: status >= 200 && status < 300,
        status,
        url,
        redirected: false,
        headers: reply.headers ?? {},
        truncated: false,
        text: async () => text,
        json: async () => (reply.json !== undefined ? reply.json : JSON.parse(text)),
      } as unknown as HttpResponse
    },
  }

  const unavailable = (name: string) =>
    new Proxy({}, {
      get: () => async () => {
        throw new MockDupinError('unavailable', `${name} is unavailable in the test host`)
      },
    })

  const sdk = {
    apiVersion: 5,
    DupinError: MockDupinError,
    items: { invalidate: () => void invalidated++ },
    storage,
    http,
    files: unavailable('files'),
    exec: {
      run: async (profile: string, inputs?: Record<string, string>) => {
        for (const [key, value] of Object.entries(inputs ?? {})) {
          if (typeof value !== 'string') throw new MockDupinError('invalid', `${key}: must be text.`)
        }
        const reply = typeof options.exec === 'function' ? options.exec(profile, inputs) : options.exec?.[profile]
        if (!reply) throw new MockDupinError('unavailable', `no mock exec reply for ${profile}`)
        return { code: reply.code ?? 0, signal: null, timedOut: false, stdout: reply.stdout ?? '', stderr: reply.stderr ?? '' }
      },
    },
    clipboard: unavailable('clipboard'),
    dictionary: unavailable('dictionary'),
    calculator: unavailable('calculator'),
    snippets: unavailable('snippets'),
    calendar: unavailable('calendar'),
    contacts: unavailable('contacts'),
    windows: unavailable('windows'),
    context: unavailable('context'),
    apps: unavailable('apps'),
    audio: unavailable('audio'),
    bluetooth: unavailable('bluetooth'),
  } as unknown as DupinSDK

  return { sdk, requests, stored: () => [...records], invalidations: () => invalidated }
}
