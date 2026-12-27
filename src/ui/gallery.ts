// The lightbox gallery's pure parts (no DOM, unit-tested): which picture is shown, where ← / →
// go (they wrap around, like Linear), what a key does, and which neighbours to load early.

export type GalleryAction = 'prev' | 'next' | 'first' | 'last' | 'close'

/** An index inside a gallery of `count` pictures (0 when the gallery is empty). */
export function clampIndex(index: number, count: number): number {
  if (count <= 0 || !Number.isFinite(index)) return 0
  return Math.min(Math.max(0, Math.trunc(index)), count - 1)
}

/** One step back or forward; past either end it wraps around. */
export function stepIndex(index: number, delta: number, count: number): number {
  if (count <= 0) return 0
  const i = clampIndex(index, count)
  return (((i + Math.trunc(delta)) % count) + count) % count
}

/** The index an action leads to (`close` keeps it). */
export function applyAction(action: GalleryAction, index: number, count: number): number {
  switch (action) {
    case 'prev':
      return stepIndex(index, -1, count)
    case 'next':
      return stepIndex(index, 1, count)
    case 'first':
      return 0
    case 'last':
      return Math.max(0, count - 1)
    default:
      return clampIndex(index, count)
  }
}

/** What a key does in the lightbox: Esc closes; ← / → (and Home / End) move only when there is
 *  somewhere to go. Keys with a modifier are left to the app. */
export function galleryKeyAction(
  e: { key: string; altKey?: boolean; ctrlKey?: boolean; metaKey?: boolean },
  count: number
): GalleryAction | null {
  if (e.key === 'Escape') return 'close'
  if (e.altKey || e.ctrlKey || e.metaKey || count < 2) return null
  if (e.key === 'ArrowLeft') return 'prev'
  if (e.key === 'ArrowRight') return 'next'
  if (e.key === 'Home') return 'first'
  if (e.key === 'End') return 'last'
  return null
}

/** `2 / 5`; empty for a single picture. */
export function counterText(index: number, count: number): string {
  return count < 2 ? '' : `${clampIndex(index, count) + 1} / ${count}`
}

/** The pictures next to `index` (wrapping), to load before the reader gets there. */
export function neighbours(index: number, count: number): number[] {
  if (count < 2) return []
  const out = [stepIndex(index, 1, count), stepIndex(index, -1, count)]
  return out[0] === out[1] ? [out[0]] : out
}
