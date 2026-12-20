export function hashString(text: string): number {
  let h = 2166136261
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return Math.abs(h)
}

export function pickByDate<T>(items: T[], date: string): T {
  if (!items.length) throw new Error('pickByDate needs a non-empty array')
  return items[hashString(date) % items.length]
}

export function pickByKey<T>(items: T[], key: string): T {
  if (!items.length) throw new Error('pickByKey needs a non-empty array')
  return items[hashString(key) % items.length]
}

export function randomItem<T>(items: T[]): T {
  if (!items.length) throw new Error('randomItem needs a non-empty array')
  return items[Math.floor(Math.random() * items.length)]
}
