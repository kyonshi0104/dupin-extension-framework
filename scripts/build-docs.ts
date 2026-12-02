import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

const out = 'site'
const pages = [
  { file: 'README.md', slug: 'index', title: 'Overview' },
  ...(await readdir('docs'))
    .filter((f) => f.endsWith('.md'))
    .sort()
    .map((f) => ({ file: join('docs', f), slug: f.replace(/\.md$/, ''), title: f.replace(/\.md$/, '').replace(/-/g, ' ') })),
]

const nav = pages.map((p) => `<a href="${p.slug}.html">${p.title}</a>`).join('')
const css = `body{font:16px/1.6 system-ui,sans-serif;margin:0;display:flex;min-height:100vh;color:#1d1d1f}
nav{width:200px;padding:24px;background:#f5f5f7;display:flex;flex-direction:column;gap:8px;text-transform:capitalize}
nav a{color:#0a58ca;text-decoration:none}main{max-width:820px;padding:24px 40px}
pre{background:#f5f5f7;padding:12px;overflow:auto;border-radius:6px}code{font-family:ui-monospace,monospace;font-size:.9em}
table{border-collapse:collapse}td,th{border:1px solid #d2d2d7;padding:4px 10px}`

await mkdir(out, { recursive: true })
for (const page of pages) {
  const html = Bun.markdown.html(await readFile(page.file, 'utf8')).replace(/href="(?:\.\/)?(?:docs\/)?([\w-]+)\.md"/g, 'href="$1.html"')
  await writeFile(
    join(out, `${page.slug}.html`),
    `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${page.title} · @dupin/framework</title><style>${css}</style><nav><strong>@dupin/framework</strong>${nav}</nav><main>${html}</main>`,
  )
}
console.log(`wrote ${pages.length} pages to ${out}/`)
