import type { Action, CatalogueItem } from 'dupin'
import { action, defineAction, defineCatalog, defineExtension, toast } from '@dupin/framework'

const LSOF_NONE_FOUND = 1

interface Listener {
  protocol: 'TCP' | 'UDP'
  port: number
  pid: number
  command: string
  addresses: string[]
}

function endpoint(name: string): { address: string; port: number } | null {
  if (name.includes('->')) return null
  const colon = name.lastIndexOf(':')
  const port = Number(name.slice(colon + 1))
  if (colon < 0 || !Number.isInteger(port) || port <= 0) return null
  return { address: name.slice(0, colon), port }
}

export function parseListeners(stdout: string): Listener[] {
  const listeners = new Map<string, Listener>()
  let pid = 0
  let command = ''
  let protocol = ''
  for (const line of stdout.split('\n')) {
    const field = line[0]
    const value = line.slice(1)
    if (field === 'p') pid = Number(value)
    else if (field === 'c') command = value
    else if (field === 'f') protocol = ''
    else if (field === 'P') protocol = value
    else if (field === 'n' && (protocol === 'TCP' || protocol === 'UDP')) {
      const found = endpoint(value)
      if (!found) continue
      const key = `${protocol}-${found.port}-${pid}`
      const listener = listeners.get(key) ?? { protocol, port: found.port, pid, command, addresses: [] }
      if (!listener.addresses.includes(found.address)) listener.addresses.push(found.address)
      listeners.set(key, listener)
    }
  }
  return [...listeners.values()].sort((a, b) => a.port - b.port || a.protocol.localeCompare(b.protocol) || a.pid - b.pid)
}

const terminate = defineAction({
  name: 'terminate',
  title: 'Terminate',
  input: { pid: { type: 'number', required: true }, name: { type: 'string', required: true } },
  async run({ input: { pid, name }, sdk }) {
    if (!Number.isInteger(pid) || pid <= 1) return toast(`Dupin doesn't signal ${name}`)
    const identified = await sdk.exec.run('identify', { pid: String(pid) })
    const path = (identified.stdout ?? '').trim()
    const program = path.slice(path.lastIndexOf('/') + 1)
    if (identified.code !== 0) return toast(`${name} (${pid}) has already ended`)
    if (program.toLowerCase() === 'dupin' || path.includes('/Dupin.app/')) return toast("Dupin doesn't quit itself")
    if (!program.startsWith(name) && !name.startsWith(program)) {
      return toast(`PID ${pid} now belongs to another program, so Dupin left it alone`)
    }
    const sent = await sdk.exec.run('terminate', { pid: String(pid) })
    sdk.items.invalidate()
    return toast(
      sent.code === 0 ? `Asked ${name} (${pid}) to quit` : `Couldn't signal ${name} (${pid}): it isn't yours, or it ended`,
    )
  },
})

export default defineExtension({
  name: 'port',
  actions: [terminate],
  catalog: defineCatalog(async ({ sdk }) => {
    const listed = await sdk.exec.run('sockets')
    const read = Date.now()
    if (listed.code !== 0 && listed.code !== LSOF_NONE_FOUND) throw new Error(`lsof exited ${listed.code ?? 'on a signal'}`)
    const items = parseListeners(listed.stdout ?? '')
      .slice(0, 500)
      .map(({ protocol, port, pid, command, addresses }): CatalogueItem => {
        const actions: Action[] = []
        if (protocol === 'TCP') actions.push(action.open(`http://localhost:${port}`, 'Open in Browser'))
        actions.push(
          action.copy(`localhost:${port}`, 'Copy Address'),
          action.copy(String(port), 'Copy Port'),
          terminate.with({ pid, name: command }, { confirm: `Terminate ${command}, which listens on ${port}?` }),
        )
        return {
          id: `${protocol}-${port}-${pid}`,
          title: String(port),
          subtitle: `${command} · ${pid} · ${addresses.join(', ')}`,
          keywords: [command, String(pid)],
          accessories: [{ tag: protocol }, { freshness: read }],
          actions,
        }
      })
    return { items, ttl: 2 }
  }),
})
