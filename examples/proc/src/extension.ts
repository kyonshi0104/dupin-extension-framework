import { defineAction, defineCatalog, defineExtension, toast } from '@dupin/framework'

const terminate = defineAction({
  name: 'terminate',
  title: 'Terminate',
  input: { pid: { type: 'number', required: true } },
  async run({ input, sdk }) {
    const result = await sdk.exec.run('terminate', { pid: String(input.pid) })
    sdk.items.invalidate()
    return toast(result.code === 0 ? `Sent TERM to ${input.pid}` : `kill failed (${result.code})`)
  },
})

export const parse = (stdout: string) =>
  stdout
    .split('\n')
    .map((line) => /^\s*(\d+)\s+([\d.]+)\s+(\d+)\s+(.+)$/.exec(line))
    .filter((m): m is RegExpExecArray => m !== null)
    .map(([, pid, cpu, rss, comm]) => ({ pid: Number(pid), cpu: Number(cpu), rssKiB: Number(rss), comm: comm! }))

export default defineExtension({
  name: 'proc',
  actions: [terminate],
  catalog: defineCatalog(async ({ sdk }) => {
    const { stdout } = await sdk.exec.run('processes')
    return {
      ttl: 5,
      items: parse(stdout ?? '').map((p) => ({
        id: String(p.pid),
        title: p.comm.split('/').at(-1) ?? p.comm,
        subtitle: `pid ${p.pid}`,
        keywords: [String(p.pid)],
        accessories: [{ text: `${p.cpu}%` }, { text: `${Math.round(p.rssKiB / 1024)} MB` }],
        actions: [terminate.with({ pid: p.pid }, { confirm: `Terminate ${p.pid}?` })],
      })),
    }
  }),
})
