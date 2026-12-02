import type { Action, CatalogueItem } from 'dupin'
import { action, defineAction, defineCatalog, defineExtension, defineView, toast } from '@dupin/framework'
import type { DupinSDK } from '@dupin/framework'
import { cut, isDupin, memory, ownUid, parseCommands, parseFolders, parseProcesses, stoppable } from './ps.ts'

const target = { pid: { type: 'number', required: true }, name: { type: 'string', required: true }, path: { type: 'string', required: true } } as const

async function run(sdk: DupinSDK, profile: string, inputs: Record<string, string> = {}): Promise<string> {
  const result = await sdk.exec.run(profile, inputs)
  if (result.code !== 0) throw new Error(`${profile} exited ${result.code ?? 'on a signal'}`)
  return result.stdout ?? ''
}

async function signal(sdk: DupinSDK, profile: 'terminate' | 'force-quit', { pid, name, path }: { pid: number; name: string; path: string }) {
  if (!Number.isInteger(pid) || pid <= 1 || isDupin({ name, path })) return `Dupin doesn't signal ${name}`
  const identified = await sdk.exec.run('identify', { pid: String(pid) })
  if (identified.code !== 0) return `${name} (${pid}) has already ended`
  if ((identified.stdout ?? '').trim() !== path) return `PID ${pid} now belongs to another program, so Dupin left it alone`
  const sent = await sdk.exec.run(profile, { pid: String(pid) })
  if (sent.code !== 0) return `Couldn't signal ${name} (${pid}): it isn't yours, or it ended`
  return `${profile === 'terminate' ? 'Asked' : 'Forced'} ${name} (${pid}) to quit`
}

const makeSignal = (name: string, profile: 'terminate' | 'force-quit', title: string) =>
  defineAction({
    name,
    title,
    input: target,
    async run({ input, sdk }) {
      const text = await signal(sdk, profile, input)
      sdk.items.invalidate()
      return toast(text)
    },
  })
const terminate = makeSignal('terminate', 'terminate', 'Terminate')
const forceQuit = makeSignal('forceQuit', 'force-quit', 'Force Quit')

const activityMonitor = defineAction({
  name: 'activityMonitor',
  title: 'Open Activity Monitor',
  async run({ sdk }) {
    await run(sdk, 'activity-monitor')
    return { type: 'hide' }
  },
})

const details = defineView({
  name: 'details',
  input: { ...target, user: { type: 'string', required: true }, command: { type: 'string', required: true }, folder: { type: 'string' } },
  render({ input: d }) {
    const actions: Action[] = [action.copy(String(d.pid), 'Copy PID'), action.copy(d.command || d.path, 'Copy Command')]
    if (d.path.startsWith('/')) actions.push(action.reveal(d.path))
    actions.push(terminate.with({ pid: d.pid, name: d.name, path: d.path }, { confirm: `Terminate ${d.name}?` }))
    const fence = d.command.includes('```') ? '~~~~' : '```'
    return {
      type: 'detail',
      title: d.name,
      metadata: [
        { label: 'PID', text: String(d.pid) },
        { label: 'User', text: d.user },
        { label: 'Program', text: cut(d.path, 512) },
        ...(d.folder ? [{ label: 'Folder', text: cut(d.folder, 512) }] : []),
      ],
      markdown: `${fence}\n${d.command}\n${fence}`,
      actions,
    }
  },
})

const showDetails = defineAction({
  name: 'details',
  title: 'Details',
  input: { ...target, user: { type: 'string', required: true } },
  async run({ input, sdk }) {
    const pid = String(input.pid)
    const command = parseCommands(await run(sdk, 'commands', { pids: pid })).get(input.pid)
    if (command === undefined) return toast(`${input.name} (${pid}) has already ended`)
    const listed = await sdk.exec.run('cwd', { pids: pid })
    const folder = parseFolders(listed.stdout ?? '').get(input.pid)
    return details.effect({ ...input, command: cut(command, 12 * 1024), ...(folder && { folder }) }, { title: input.name })
  },
})

export default defineExtension({
  name: 'proc',
  actions: [showDetails, activityMonitor, terminate, forceQuit],
  views: [details],
  catalog: defineCatalog(async ({ sdk, reason, cursor }) => {
    const after = reason === 'more' ? Number(cursor ?? 0) : 0
    const processes = parseProcesses(await run(sdk, 'processes'))
    const uid = ownUid(processes)
    const part = processes.filter((p) => p.pid > after).slice(0, 400)
    const commands = part.length ? parseCommands(await run(sdk, 'commands', { pids: part.map((p) => p.pid).join(',') })) : new Map<number, string>()
    const now = Date.now()
    const items = part.map((p): CatalogueItem => {
      const who = { pid: p.pid, name: p.name, path: p.path }
      const actions: Action[] = [showDetails.with({ ...who, user: p.user }), action.copy(String(p.pid), 'Copy PID')]
      if (p.path.startsWith('/')) actions.push(action.reveal(p.path))
      actions.push(activityMonitor.with({}))
      if (stoppable(p, uid)) {
        actions.push(terminate.with(who, { confirm: `Terminate ${p.name}?` }), forceQuit.with(who, { confirm: `Force ${p.name} to quit?` }))
      }
      return {
        id: String(p.pid),
        title: p.name,
        subtitle: cut(`${p.pid} · ${p.user} · ${commands.get(p.pid) ?? p.path}`, 160),
        keywords: [String(p.pid), p.user],
        time: now - p.elapsedMs,
        accessories: [{ text: `${p.cpu.toFixed(1)}%` }, { text: memory(p.rssKib) }, { freshness: now }],
        actions,
      }
    })
    const last = part.at(-1)?.pid ?? after
    const answer = { ttl: 2, cursor: String(last), more: processes.some((p) => p.pid > last) }
    return reason === 'more' ? { type: 'update', append: items, ...answer } : { items, ...answer }
  }),
})
