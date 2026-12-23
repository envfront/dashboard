// Keyboard model of the custom <Select>: pure functions so the behaviour is testable without a DOM.
export type SelectOption<T extends string = string> = { value: T; label?: string; disabled?: boolean }

/** Accepts plain values or option objects. */
export function normalizeOptions<T extends string>(options: readonly (T | SelectOption<T>)[]): SelectOption<T>[] {
  return options.map((o) => (typeof o === 'string' ? { value: o } : o))
}

export function optionLabel<T extends string>(o: SelectOption<T>): string {
  return o.label ?? o.value
}

/** Index of the next enabled option in direction `delta` (no wrap, like a native select); `from` when none. */
export function step<T extends string>(opts: readonly SelectOption<T>[], from: number, delta: 1 | -1): number {
  let i = from
  while (true) {
    i += delta
    if (i < 0 || i >= opts.length) return from < 0 || from >= opts.length ? edge(opts, delta === 1 ? 'first' : 'last') : from
    if (!opts[i]!.disabled) return i
  }
}

/** First / last enabled option; -1 when every option is disabled. */
export function edge<T extends string>(opts: readonly SelectOption<T>[], which: 'first' | 'last'): number {
  if (which === 'first') return opts.findIndex((o) => !o.disabled)
  for (let i = opts.length - 1; i >= 0; i--) if (!opts[i]!.disabled) return i
  return -1
}

/** Type-ahead: next enabled option (after `from`, wrapping) whose label starts with `prefix`; -1 when none. */
export function findByPrefix<T extends string>(opts: readonly SelectOption<T>[], prefix: string, from: number): number {
  const q = prefix.toLowerCase()
  if (!q) return -1
  for (let n = 1; n <= opts.length; n++) {
    const i = (from + n) % opts.length
    const o = opts[i]!
    if (!o.disabled && optionLabel(o).toLowerCase().startsWith(q)) return i
  }
  return -1
}
