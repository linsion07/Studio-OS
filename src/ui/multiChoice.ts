// Keep a single display string compatible with existing drafts, shared snapshots and Excel cells.
export function choices(values: string[]) {
  return [
    ...new Set(
      values
        .flatMap((v) => v.split('、'))
        .map((v) => v.trim())
        .filter(Boolean),
    ),
  ]
}

export function toggleChoice(current: string, value: string, limit: number) {
  const selected = new Set(choices([current]))
  if (!selected.delete(value)) selected.add(value)
  const result = [...selected].join('、')
  return result.length <= limit ? result : current
}
