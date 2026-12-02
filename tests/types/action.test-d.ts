import { defineAction } from '../../src/index.ts'

const save = defineAction({
  name: 'save',
  title: 'Save',
  input: { text: { type: 'string', required: true } },
  run: ({ input }) => {
    const text: string = input.text
    void text
  },
})

save.with({ text: 'Hello' })
// @ts-expect-error wrong type
save.with({ text: 123 })
// @ts-expect-error missing required field
save.with({})

const scalar = defineAction({ name: 's', title: 'S', scalar: { type: 'number', required: true }, run: ({ input }) => void (input satisfies number) })
scalar.with(1)
// @ts-expect-error a scalar action takes the bare value
scalar.with('x')
