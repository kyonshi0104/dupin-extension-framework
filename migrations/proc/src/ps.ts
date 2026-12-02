export interface Process {
  pid: number
  ppid: number
  uid: number
  user: string
  cpu: number
  rssKib: number
  elapsedMs: number
  path: string
  name: string
}

const PROCESS = /^\s*(\d+)\s+(\d+)\s+(\d+)\s+(\S+)\s+([\d.,]+)\s+(\d+)\s+(\S+)\s+(.+)$/u

export function etimeMs(text: string): number {
  const [days, clock] = text.includes('-') ? text.split('-') : ['0', text]
  const parts = clock!.split(':').map(Number)
  while (parts.length < 3) parts.unshift(0)
  const [hours, minutes, seconds] = parts as [number, number, number]
  return (((Number(days) * 24 + hours) * 60 + minutes) * 60 + seconds) * 1000
}

export function basename(path: string): string {
  const trimmed = path.replace(/\/+$/u, '')
  return trimmed.slice(trimmed.lastIndexOf('/') + 1) || trimmed
}

export function parseProcesses(stdout: string): Process[] {
  const processes: Process[] = []
  for (const line of stdout.split('\n')) {
    const m = PROCESS.exec(line)
    if (!m) continue
    const path = m[8]!.trim()
    processes.push({
      pid: Number(m[1]), ppid: Number(m[2]), uid: Number(m[3]), user: m[4]!,
      cpu: Number(m[5]!.replace(',', '.')), rssKib: Number(m[6]), elapsedMs: etimeMs(m[7]!),
      path, name: basename(path),
    })
  }
  return processes.sort((a, b) => a.pid - b.pid)
}

export function parseCommands(stdout: string): Map<number, string> {
  const commands = new Map<number, string>()
  for (const line of stdout.split('\n')) {
    const m = /^\s*(\d+)\s(.*)$/u.exec(line)
    if (m) commands.set(Number(m[1]), m[2]!.trim())
  }
  return commands
}

export function parseFolders(stdout: string): Map<number, string> {
  const folders = new Map<number, string>()
  let pid = 0
  for (const line of stdout.split('\n')) {
    if (line.startsWith('p')) pid = Number(line.slice(1))
    else if (line.startsWith('n') && pid > 0) folders.set(pid, line.slice(1))
  }
  return folders
}

export const isDupin = (p: Pick<Process, 'name' | 'path'>) => p.name.toLowerCase() === 'dupin' || p.path.includes('/Dupin.app/')

export function ownUid(processes: readonly Process[]): number | null {
  const dupin = new Set(processes.filter(isDupin).map((p) => p.pid))
  const listing = processes.find((p) => p.path === '/bin/ps' && dupin.has(p.ppid))
  return listing?.uid ?? processes.find(isDupin)?.uid ?? null
}

export const stoppable = (p: Process, uid: number | null) => p.pid > 1 && uid !== null && p.uid === uid && !isDupin(p)

export const cut = (text: string, length: number) => (text.length > length ? `${text.slice(0, length - 1)}…` : text)

export function memory(kib: number): string {
  if (kib >= 1024 * 1024) return `${(kib / 1024 / 1024).toFixed(1)} GB`
  if (kib >= 1024) return `${Math.round(kib / 1024)} MB`
  return `${kib} KB`
}
