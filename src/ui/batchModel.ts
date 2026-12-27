// The Batch Hub's pure parts: counters, filters and the repos of a group.
import type { BatchItem } from '../protocol.ts'
import { batchPrSlug, type BatchPr } from '../shared/keys.ts'

export type BatchFilter = 'all' | 'open' | 'failing' | 'merged'

export interface BatchCounts {
  total: number
  open: number
  /** Open PRs whose checks all passed. */
  passing: number
  failing: number
  merged: number
  loading: number
  errors: number
}

/** Rows by their `repo#number`, so a row keeps its data while the group is reordered. */
export function itemKey(repo: string, number: number): string {
  return `${repo}#${number}`.toLowerCase()
}

export function batchCounts(prs: BatchPr[], items: ReadonlyMap<string, BatchItem>): BatchCounts {
  const counts: BatchCounts = { total: prs.length, open: 0, passing: 0, failing: 0, merged: 0, loading: 0, errors: 0 }
  for (const p of prs) {
    const item = items.get(itemKey(batchPrSlug(p), p.number))
    if (!item) {
      counts.loading++
      continue
    }
    if (!item.pr) {
      counts.errors++
      continue
    }
    const pr = item.pr
    if (pr.state === 'MERGED') counts.merged++
    if (pr.state === 'OPEN') counts.open++
    if (pr.checks.state === 'failure' && pr.state === 'OPEN') counts.failing++
    if (pr.checks.state === 'success' && pr.state === 'OPEN') counts.passing++
  }
  return counts
}

/** The distinct repos of a group, in order of first appearance. */
export function batchRepos(prs: BatchPr[]): string[] {
  const seen = new Map<string, string>()
  for (const p of prs) {
    const slug = batchPrSlug(p)
    if (!seen.has(slug.toLowerCase())) seen.set(slug.toLowerCase(), slug)
  }
  return [...seen.values()]
}

/** The PRs a filter, a repo chip and a search leave on screen. Rows still loading (or broken)
 *  only show under "All". */
export function filterBatch(
  prs: BatchPr[],
  items: ReadonlyMap<string, BatchItem>,
  options: { filter: BatchFilter; repo: string | null; search: string }
): BatchPr[] {
  const q = options.search.trim().toLowerCase().replace(/^#/, '')
  return prs.filter((p) => {
    const slug = batchPrSlug(p)
    if (options.repo && slug.toLowerCase() !== options.repo.toLowerCase()) return false
    const pr = items.get(itemKey(slug, p.number))?.pr
    if (options.filter !== 'all') {
      if (!pr) return false
      if (options.filter === 'open' && pr.state !== 'OPEN') return false
      if (options.filter === 'merged' && pr.state !== 'MERGED') return false
      if (options.filter === 'failing' && !(pr.state === 'OPEN' && pr.checks.state === 'failure')) return false
    }
    if (!q) return true
    return (
      String(p.number).startsWith(q) ||
      `${slug}#${p.number}`.toLowerCase().includes(q) ||
      Boolean(pr && (pr.title.toLowerCase().includes(q) || pr.author.toLowerCase().includes(q)))
    )
  })
}

// ------------------------------------------------------------------ the Batch PR Switcher

export interface BatchPosition {
  /** Where the PR sits in the group, or -1 when it is not (any more) in it. */
  index: number
  total: number
  prev: BatchPr | null
  next: BatchPr | null
}

function samePr(a: BatchPr, b: BatchPr): boolean {
  return itemKey(batchPrSlug(a), a.number) === itemKey(batchPrSlug(b), b.number)
}

/** The PR's place in the group and its neighbours. `‹` / `›` stop at the ends (no wrapping): the
 *  first PR has no previous one, the last no next one. */
export function batchPosition(prs: readonly BatchPr[], current: BatchPr | null): BatchPosition {
  const index = current ? prs.findIndex((p) => samePr(p, current)) : -1
  return {
    index,
    total: prs.length,
    prev: index > 0 ? prs[index - 1] : null,
    next: index >= 0 && index < prs.length - 1 ? prs[index + 1] : null
  }
}

/** The PR `delta` steps away (−1 previous, +1 next), or null past either end. */
export function stepBatch(prs: readonly BatchPr[], current: BatchPr | null, delta: number): BatchPr | null {
  const { index } = batchPosition(prs, current)
  if (index < 0) return null
  return prs[index + Math.trunc(delta)] ?? null
}

/** The switcher's search: `#412`, a number, the repo, `repo#412`, the title or the author. */
export function switcherMatches(prs: readonly BatchPr[], items: ReadonlyMap<string, BatchItem>, query: string): BatchPr[] {
  return filterBatch([...prs], items, { filter: 'all', repo: null, search: query })
}

export type SwitcherKey = { kind: 'move'; active: number } | { kind: 'pick'; active: number } | { kind: 'close' } | null

/** What a key does in the open switcher list: ↑ / ↓ move (wrapping, like a menu), Home / End jump,
 *  Enter picks the active row, Esc closes. */
export function switcherKey(key: string, active: number, count: number): SwitcherKey {
  if (key === 'Escape') return { kind: 'close' }
  if (count <= 0) return null
  const at = active >= 0 && active < count ? active : -1
  if (key === 'ArrowDown') return { kind: 'move', active: at < 0 ? 0 : (at + 1) % count }
  if (key === 'ArrowUp') return { kind: 'move', active: at < 0 ? count - 1 : (at - 1 + count) % count }
  if (key === 'Home') return { kind: 'move', active: 0 }
  if (key === 'End') return { kind: 'move', active: count - 1 }
  if (key === 'Enter') return at < 0 ? null : { kind: 'pick', active: at }
  return null
}
