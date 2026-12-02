import type { CommandDef } from './define.ts'
import type { Token, Tokenized } from './tokenizer.ts'

export type Route =
  | { kind: 'empty' }
  | { kind: 'partial'; prefix: string; candidates: readonly CommandDef<any>[]; parent?: CommandDef<any> }
  | { kind: 'found'; command: CommandDef<any>; path: string[]; rest: Token[] }
  | { kind: 'unknown'; word: string }

/** Walk the command tree along the leading words of the query. */
export function route(commands: readonly CommandDef<any>[], input: Tokenized): Route {
  const { tokens, trailingSpace } = input
  if (tokens.length === 0) return { kind: 'empty' }

  let level = commands
  let command: CommandDef<any> | undefined
  const path: string[] = []
  let index = 0
  for (; index < tokens.length; index++) {
    const exact = level.find((c) => c.name === tokens[index]!.value)
    if (!exact) break
    command = exact
    path.push(exact.name)
    level = exact.commands ?? []
  }

  const rest = tokens.slice(index)
  const typingLast = rest.length === 1 && !trailingSpace
  if (typingLast) {
    const prefix = rest[0]!.value
    const candidates = level.filter((c) => c.name.startsWith(prefix))
    if (candidates.length) return { kind: 'partial', prefix, candidates, ...(command && { parent: command }) }
  }
  if (!command) return { kind: 'unknown', word: tokens[0]!.value }
  return { kind: 'found', command, path, rest }
}
