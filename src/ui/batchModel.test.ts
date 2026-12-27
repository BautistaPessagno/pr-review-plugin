import { assert, test } from 'orca/testing'
import type { BatchItem, PrSummary } from '../protocol.ts'
import { batchCounts, batchPosition, batchRepos, filterBatch, itemKey, stepBatch, switcherKey, switcherMatches } from './batchModel.ts'

function summary(number: number, extra: Partial<PrSummary> = {}): PrSummary {
  return {
    number,
    title: `Change ${number}`,
    author: 'alice',
    authorIsBot: false,
    headRefName: 'feat',
    baseRefName: 'main',
    isDraft: false,
    state: 'OPEN',
    reviewDecision: '',
    checks: { state: 'success', total: 1, passed: 1, failed: 0, pending: 0, skipped: 0 },
    additions: 1,
    deletions: 1,
    updatedAt: '',
    url: '',
    ...extra
  }
}

const prs = [
  { owner: 'octo', repo: 'demo', number: 1 },
  { owner: 'octo', repo: 'demo', number: 2 },
  { owner: 'acme', repo: 'web', number: 3 },
  { owner: 'acme', repo: 'web', number: 4 },
  { owner: 'acme', repo: 'web', number: 5 }
]

function items(): Map<string, BatchItem> {
  const map = new Map<string, BatchItem>()
  const put = (repo: string, number: number, item: Partial<BatchItem>) => map.set(itemKey(repo, number), { repo, number, ...item })
  put('octo/demo', 1, { pr: summary(1, { title: 'Rate limiter' }) })
  put('octo/demo', 2, { pr: summary(2, { checks: { state: 'failure', total: 2, passed: 1, failed: 1, pending: 0, skipped: 0 } }) })
  put('acme/web', 3, { pr: summary(3, { state: 'MERGED' }) })
  put('acme/web', 4, { error: 'Not Found' })
  // #5 is still loading.
  return map
}

test('the hub counts open, passing, failing and merged PRs', () => {
  assert.deepEqual(batchCounts(prs, items()), { total: 5, open: 2, passing: 1, failing: 1, merged: 1, loading: 1, errors: 1 })
  assert.deepEqual(batchRepos(prs), ['octo/demo', 'acme/web'])
})

test('filters, repo chips and search narrow the rows', () => {
  const nums = (list: { number: number }[]) => list.map((p) => p.number)
  const it = items()
  assert.deepEqual(nums(filterBatch(prs, it, { filter: 'all', repo: null, search: '' })), [1, 2, 3, 4, 5])
  assert.deepEqual(nums(filterBatch(prs, it, { filter: 'open', repo: null, search: '' })), [1, 2])
  assert.deepEqual(nums(filterBatch(prs, it, { filter: 'failing', repo: null, search: '' })), [2])
  assert.deepEqual(nums(filterBatch(prs, it, { filter: 'merged', repo: null, search: '' })), [3])
  assert.deepEqual(nums(filterBatch(prs, it, { filter: 'all', repo: 'acme/web', search: '' })), [3, 4, 5])
  assert.deepEqual(nums(filterBatch(prs, it, { filter: 'all', repo: null, search: 'rate' })), [1])
  assert.deepEqual(nums(filterBatch(prs, it, { filter: 'all', repo: null, search: '#4' })), [4])
  assert.deepEqual(nums(filterBatch(prs, it, { filter: 'open', repo: 'acme/web', search: '' })), [])
})

test('switcher: position, previous and next stop at the ends of the group', () => {
  const at = (n: number) => prs.find((p) => p.number === n) ?? null
  assert.deepEqual(batchPosition(prs, at(3)), { index: 2, total: 5, prev: at(2), next: at(4) })
  assert.deepEqual(batchPosition(prs, at(1)), { index: 0, total: 5, prev: null, next: at(2) })
  assert.deepEqual(batchPosition(prs, at(5)), { index: 4, total: 5, prev: at(4), next: null })
  // A PR removed from the group: no position, no neighbours.
  assert.deepEqual(batchPosition(prs, { owner: 'zzz', repo: 'gone', number: 9 }), { index: -1, total: 5, prev: null, next: null })
  assert.deepEqual(batchPosition(prs, null), { index: -1, total: 5, prev: null, next: null })
  // The same PR spelled with other case still matches.
  assert.equal(batchPosition(prs, { owner: 'ACME', repo: 'Web', number: 4 }).index, 3)
  assert.deepEqual(stepBatch(prs, at(3), 1), at(4))
  assert.deepEqual(stepBatch(prs, at(3), -1), at(2))
  assert.equal(stepBatch(prs, at(5), 1), null, 'no wrapping past the last')
  assert.equal(stepBatch(prs, at(1), -1), null, 'no wrapping before the first')
  assert.equal(stepBatch(prs, null, 1), null)
  const one = [prs[0]]
  assert.deepEqual(batchPosition(one, prs[0]), { index: 0, total: 1, prev: null, next: null })
})

test('switcher: jump straight to a PR by searching number, repo or title', () => {
  const items = new Map<string, BatchItem>([
    [itemKey('acme/web', 4), { repo: 'acme/web', number: 4, pr: summary(4, { title: 'Fix the login race' }) }],
    [itemKey('octo/demo', 2), { repo: 'octo/demo', number: 2, pr: summary(2, { title: 'Docs' }) }]
  ])
  assert.deepEqual(switcherMatches(prs, items, '').map((p) => p.number), [1, 2, 3, 4, 5])
  assert.deepEqual(switcherMatches(prs, items, '#4').map((p) => p.number), [4])
  assert.deepEqual(switcherMatches(prs, items, 'login').map((p) => p.number), [4])
  assert.deepEqual(switcherMatches(prs, items, 'acme/web').map((p) => p.number), [3, 4, 5])
  assert.deepEqual(switcherMatches(prs, items, 'demo#2').map((p) => p.number), [2])
  assert.deepEqual(switcherMatches(prs, items, 'nothing'), [])
})

test('switcher keys: ↑ / ↓ wrap through the list, Enter picks, Esc closes', () => {
  assert.deepEqual(switcherKey('ArrowDown', 0, 3), { kind: 'move', active: 1 })
  assert.deepEqual(switcherKey('ArrowDown', 2, 3), { kind: 'move', active: 0 })
  assert.deepEqual(switcherKey('ArrowUp', 0, 3), { kind: 'move', active: 2 })
  assert.deepEqual(switcherKey('ArrowUp', -1, 3), { kind: 'move', active: 2 })
  assert.deepEqual(switcherKey('ArrowDown', -1, 3), { kind: 'move', active: 0 })
  assert.deepEqual(switcherKey('Home', 2, 3), { kind: 'move', active: 0 })
  assert.deepEqual(switcherKey('End', 0, 3), { kind: 'move', active: 2 })
  assert.deepEqual(switcherKey('Enter', 1, 3), { kind: 'pick', active: 1 })
  assert.equal(switcherKey('Enter', -1, 3), null)
  assert.equal(switcherKey('Enter', 5, 3), null, 'an active row past a shorter list picks nothing')
  assert.deepEqual(switcherKey('Escape', 1, 3), { kind: 'close' })
  assert.deepEqual(switcherKey('Escape', 0, 0), { kind: 'close' })
  assert.equal(switcherKey('ArrowDown', 0, 0), null)
  assert.equal(switcherKey('a', 0, 3), null)
})
