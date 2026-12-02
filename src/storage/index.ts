import type { Json, StoredRecord } from 'dupin'
import type { DupinSDK } from '../core/context.ts'

export interface TypedStorage<T> {
  get<K extends keyof T & string>(key: K): Promise<T[K] | undefined>
  set<K extends keyof T & string>(key: K, value: T[K]): Promise<void>
  delete<K extends keyof T & string>(key: K): Promise<boolean>
  keys(): Promise<(keyof T & string)[]>
}

export interface StorageDef<T> {
  readonly kind: 'typed-storage'
  /** Bind to the host's `storage` service. */
  use(backend: DupinSDK['storage']): TypedStorage<T>
  /** Phantom type carrier. */
  readonly __type?: T
}

interface Entry {
  k: string
  v: Json
}

const isEntry = (data: Json): data is Entry & Json =>
  typeof data === 'object' && data !== null && !Array.isArray(data) && typeof (data as { k?: unknown }).k === 'string'

/**
 * A typed key-value view over Dupin's record store. Each key is one keyed record, so a write
 * replaces the previous value. Reads scan the store (200 records per page), so keep the key
 * count small; use `sdk.storage` directly for large collections.
 */
export function defineStorage<T extends object>(): StorageDef<T> {
  return {
    kind: 'typed-storage',
    use(backend) {
      const find = async (key: string): Promise<StoredRecord | undefined> => {
        let before: string | undefined
        for (;;) {
          const page = await backend.list({ limit: 200, ...(before && { before }) })
          const hit = page.records.find((r) => isEntry(r.data) && r.data.k === key)
          if (hit) return hit
          if (!page.next) return undefined
          before = page.next
        }
      }
      return {
        async get(key) {
          const record = await find(key)
          return record && isEntry(record.data) ? (record.data.v as never) : undefined
        },
        async set(key, value) {
          await backend.put({ k: key, v: value as Json }, { key })
        },
        async delete(key) {
          const record = await find(key)
          return record ? backend.delete(record.id) : false
        },
        async keys() {
          const out: string[] = []
          let before: string | undefined
          for (;;) {
            const page = await backend.list({ limit: 200, ...(before && { before }) })
            for (const r of page.records) if (isEntry(r.data)) out.push(r.data.k)
            if (!page.next) break
            before = page.next
          }
          return out as never
        },
      }
    },
  }
}
