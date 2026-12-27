// A repo's badge: the repo name on a stable hue, the same in the Batch Hub rows, its repo filter
// and the Batch PR Switcher.
import { h } from './dom.ts'

/** A stable hue per repo, so its badge looks the same everywhere. */
export function repoHue(slug: string): number {
  let hash = 0
  for (let i = 0; i < slug.length; i++) hash = (hash * 31 + slug.charCodeAt(i)) | 0
  return Math.abs(hash) % 360
}

export function repoChip(slug: string, onClick?: (e: Event) => void, on = false): HTMLElement {
  const short = slug.split('/').pop() ?? slug
  return h(
    onClick ? 'button' : 'span',
    { class: `repo-chip${on ? ' on' : ''}`, style: `--rh:${repoHue(slug.toLowerCase())}`, title: slug, ...(onClick ? { onClick } : {}) },
    short
  )
}
