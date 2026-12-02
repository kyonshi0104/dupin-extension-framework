import type { Action, ActionEffect, AudioDevice, AudioTransport, CatalogueItem } from 'dupin'
import { defineAction, defineCatalog, defineExtension, toast } from '@dupin/framework'
import type { DupinSDK } from '@dupin/framework'

const VOLUME_STEP = 0.1
const MAX_TENTHS = 3
type Direction = 'output' | 'input'

const TRANSPORTS: Record<AudioTransport, string> = {
  'built-in': 'Built-in', bluetooth: 'Bluetooth', usb: 'USB', airplay: 'AirPlay', hdmi: 'HDMI',
  displayport: 'DisplayPort', thunderbolt: 'Thunderbolt', firewire: 'FireWire', pci: 'PCI',
  virtual: 'Virtual', aggregate: 'Aggregate', continuity: 'Continuity', other: 'Other',
}

function icon(device: AudioDevice, direction: Direction): `sf:${string}` {
  if (device.transport === 'bluetooth') return 'sf:headphones'
  if (device.transport === 'airplay') return 'sf:airplayaudio'
  if (device.transport === 'continuity') return 'sf:iphone'
  if (device.transport === 'hdmi' || device.transport === 'displayport') return 'sf:display'
  return direction === 'output' ? 'sf:speaker.wave.2' : 'sf:mic'
}

const percent = (volume: number) => `${Math.round(volume * 100)}%`

export function stepped(volume: number, direction: 1 | -1): number {
  const steps = (volume + (direction * VOLUME_STEP) / 2) / VOLUME_STEP
  const next = direction > 0 ? Math.ceil(steps - 1e-6) : Math.floor(steps + 1e-6)
  return Math.min(1, Math.max(0, Math.round(next * VOLUME_STEP * 100) / 100))
}

function utf8Bytes(text: string): number {
  let length = 0
  for (const char of text) {
    const code = char.codePointAt(0) ?? 0
    length += code < 0x80 ? 1 : code < 0x800 ? 2 : code < 0x10000 ? 3 : 4
  }
  return length
}

function rowId(direction: Direction, id: string): string {
  const plain = `${direction}:${id}`
  if (utf8Bytes(plain) <= 128) return plain
  const fnv1a = (seed: number) => {
    let hash = seed
    for (let i = 0; i < id.length; i++) hash = Math.imul(hash ^ id.charCodeAt(i), 0x01000193) >>> 0
    return hash.toString(16).padStart(8, '0')
  }
  return `${direction}#${fnv1a(0x811c9dc5)}${fnv1a(0x050c5d1f)}`
}

/** Run a change, report it as a toast, and refresh the catalogue however it ends. */
async function changed(sdk: DupinSDK, name: string, change: () => Promise<string>): Promise<ActionEffect | void> {
  try {
    return toast(await change())
  } catch (error) {
    if (!(error instanceof sdk.DupinError)) throw error
    if (error.code === 'needs-consent') return
    if (error.code === 'not-found') return toast(`${name} is no longer connected`)
    return toast(error.message)
  } finally {
    sdk.items.invalidate()
  }
}

const device = { id: { type: 'string', required: true }, name: { type: 'string', required: true } } as const

const use = defineAction({
  name: 'use',
  title: 'Use',
  input: { direction: { type: 'string', required: true }, ...device },
  run: ({ input: { direction, id, name }, sdk }) =>
    changed(sdk, name, async () => {
      const now = await sdk.audio.setDefault({ direction: direction as Direction, id })
      if (!now.default) return `macOS hasn't switched to ${name} yet`
      return direction === 'output' ? `Playing through ${name}` : `Recording from ${name}`
    }),
})

const setMuted = (name: string, title: string, muted: boolean) =>
  defineAction({
    name,
    title,
    input: device,
    run: ({ input: { id, name }, sdk }) =>
      changed(sdk, name, async () => {
        const now = await sdk.audio.setMuted({ id, muted })
        if (now.muted !== muted) return `macOS hasn't ${muted ? 'muted' : 'unmuted'} ${name} yet`
        return muted ? `Muted ${name}` : `Unmuted ${name}`
      }),
  })

const stepVolume = (name: string, title: string, direction: 1 | -1) =>
  defineAction({
    name,
    title,
    input: device,
    run: ({ input: { id, name }, sdk }) =>
      changed(sdk, name, async () => {
        const found = (await sdk.audio.devices()).outputs.find((d) => d.id === id)
        if (found === undefined) return `${name} is no longer connected`
        if (found.volume === null) return `${name} has no volume Dupin can set`
        const from = found.volume
        let now = found
        let target = from
        for (let attempt = 0; attempt < MAX_TENTHS; attempt++) {
          const next = stepped(target, direction)
          if (next === target) break
          target = next
          now = await sdk.audio.setVolume({ id, volume: target })
          if (now.volume !== null && (now.volume - from) * direction > 0) break
        }
        if (target !== from && now.volume === from) return `${name} didn't move from ${percent(from)}`
        const level = now.volume === null ? '' : ` ${percent(now.volume)}`
        return `${name} volume${level}${now.muted ? ', muted' : ''}`
      }),
  })

const mute = setMuted('mute', 'Mute', true)
const unmute = setMuted('unmute', 'Unmute', false)
const louder = stepVolume('louder', 'Volume Up', 1)
const quieter = stepVolume('quieter', 'Volume Down', -1)

function row(d: AudioDevice, direction: Direction): CatalogueItem {
  const { id, name } = d
  const label = direction === 'output' ? 'Output' : 'Input'
  const actions: Action[] = [use.with({ direction, id, name }, { title: `Use for ${label}` })]
  const accessories: CatalogueItem['accessories'] = []
  if (d.default) accessories.push({ tag: 'Default' })
  if (d.muted) accessories.push({ tag: 'Muted' })
  else if (d.volume !== null) accessories.push({ text: percent(d.volume) })
  if (d.muted !== null) actions.push((d.muted ? unmute : mute).with({ id, name }))
  if (d.volume !== null) actions.push(louder.with({ id, name }), quieter.with({ id, name }))
  return {
    id: rowId(direction, id),
    title: name,
    subtitle: `${label} · ${TRANSPORTS[d.transport]}`,
    icon: icon(d, direction),
    keywords: [label, TRANSPORTS[d.transport]],
    accessories,
    actions,
  }
}

export default defineExtension({
  name: 'audio',
  actions: [use, mute, unmute, louder, quieter],
  catalog: defineCatalog(async ({ sdk }) => {
    const { outputs, inputs } = await sdk.audio.devices()
    const sections = [
      { title: 'Output', items: outputs.map((d) => row(d, 'output')) },
      { title: 'Input', items: inputs.map((d) => row(d, 'input')) },
    ].filter((section) => section.items.length > 0)
    if (sections.length === 0) {
      return { items: [{ id: 'none', title: 'No sound devices', subtitle: 'macOS lists no output or input', actions: [] }], ttl: 2 }
    }
    return { sections, ttl: 2 }
  }),
})
