import { createAdapter, defineExtension, row } from '../src/index.ts'

const q = 'the quick brown fox jumps over the lazy dog'
const raw = (query: string) => {
  const input = query.trim()
  return input ? [{ title: `${input.split(/\s+/u).length} words`, text: String(input.split(/\s+/u).length) }] : []
}
const adapter = createAdapter(defineExtension({ name: 'wc', search: ({ query }) => query ? [row({ title: `${query.split(/\s+/u).length} words`, text: String(query.split(/\s+/u).length) })] : [] }))

async function time(fn: () => unknown, n = 20000): Promise<number[]> {
  for (let i = 0; i < 2000; i++) await fn()
  const xs: number[] = []
  for (let i = 0; i < n; i++) {
    const t = performance.now()
    await fn()
    xs.push((performance.now() - t) * 1000)
  }
  return xs.sort((a, b) => a - b)
}
const pct = (xs: number[], p: number) => xs[Math.floor(xs.length * p)]!
const a = await time(() => raw(q))
const b = await time(() => adapter.search!(q, { limit: 50 }))
console.log(`raw SDK function   p50 ${pct(a, 0.5).toFixed(2)} µs  p95 ${pct(a, 0.95).toFixed(2)} µs`)
console.log(`framework adapter  p50 ${pct(b, 0.5).toFixed(2)} µs  p95 ${pct(b, 0.95).toFixed(2)} µs`)
console.log(`added overhead     p50 ${(pct(b, 0.5) - pct(a, 0.5)).toFixed(2)} µs  p95 ${(pct(b, 0.95) - pct(a, 0.95)).toFixed(2)} µs`)
