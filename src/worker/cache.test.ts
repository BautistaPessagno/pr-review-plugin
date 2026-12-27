import { assert, test } from 'orca/testing'
import { CACHE_TTL_MS, cacheRepo, isPrKey, listCacheKey, prCacheKey, repoOfKey, TtlCache } from './cache.ts'

test('a hit answers the stored value and when it was read', () => {
  let clock = 100
  const cache = new TtlCache<string>({ now: () => clock })
  assert.equal(cache.get('a'), null)
  assert.deepEqual(cache.set('a', 'x'), { value: 'x', at: 100 })
  clock = 100 + CACHE_TTL_MS - 1
  assert.deepEqual(cache.get('a'), { value: 'x', at: 100 })
})

test('entries expire at the TTL; maxAge 0 (force) never hits, Infinity takes any age', () => {
  let clock = 0
  const cache = new TtlCache<number>({ ttlMs: 1000, now: () => clock })
  cache.set('k', 1)
  assert.equal(cache.get('k', 0), null, 'force skips the cache')
  assert.equal(cache.get('k')?.value, 1, 'and leaves the entry for others')
  clock = 999
  assert.equal(cache.get('k', 500), null, 'a shorter maxAge misses')
  assert.equal(cache.get('k', Number.POSITIVE_INFINITY)?.value, 1)
  clock = 1000
  assert.equal(cache.get('k', Number.POSITIVE_INFINITY)?.value, 1, 'Infinity: the later pages of one snapshot')
  assert.equal(cache.get('k'), null, 'past the TTL')
  assert.equal(cache.size, 0, 'and forgotten')
})

test('the least recently used entry goes first past the cap', () => {
  const cache = new TtlCache<number>({ max: 2 })
  cache.set('a', 1)
  cache.set('b', 2)
  cache.get('a')
  cache.set('c', 3)
  assert.equal(cache.get('b'), null, 'b was used least recently')
  assert.equal(cache.get('a')?.value, 1)
  assert.equal(cache.get('c')?.value, 3)
})

test('deleteWhere drops a PR and its commits, or a whole repo', () => {
  const cache = new TtlCache<number>()
  cache.set(prCacheKey('Octo/Demo', 7), 1)
  cache.set(`${prCacheKey('octo/demo', 7)}@abc1234`, 2)
  cache.set(prCacheKey('octo/demo', 70), 3)
  cache.set(prCacheKey('acme/web', 7), 4)
  cache.set(listCacheKey('octo/demo', 'open', '', 100), 5)
  assert.equal(cache.deleteWhere((k) => isPrKey(k, 'octo/DEMO', 7)), 2)
  assert.ok(cache.has(prCacheKey('octo/demo', 70)), '#70 is another PR')
  assert.equal(cache.deleteWhere((k) => repoOfKey(k) === 'octo/demo'), 2, '#70 and the list')
  assert.ok(cache.has(prCacheKey('acme/web', 7)))
})

test('cache keys ignore the slug case; lists key by state, search and size', () => {
  assert.equal(prCacheKey('Octo/Demo', 7), 'octo/demo#7')
  assert.equal(repoOfKey('octo/demo#7@abc'), 'octo/demo')
  assert.equal(repoOfKey(listCacheKey('Octo/Demo', 'open', ' Fix ', 30)), 'octo/demo')
  assert.notEqual(listCacheKey('o/r', 'open', '', 30), listCacheKey('o/r', 'closed', '', 30))
  assert.equal(listCacheKey('o/r', 'open', ' Fix ', 30), listCacheKey('O/R', 'open', 'fix', 30))
})

test('cache keys always carry the host: GitHub, GitHub Enterprise and GitLab never share an entry', () => {
  const github = cacheRepo({ host: 'github.com', owner: 'Team', repo: 'Demo' })
  const gitlab = cacheRepo({ host: 'gitlab.com', owner: 'team', repo: 'demo' })
  const ghe = cacheRepo({ host: 'git.corp.example', owner: 'team', repo: 'demo' })
  const nested = cacheRepo({ host: 'gitlab.com', owner: 'platform/backend', repo: 'service' })
  assert.equal(github, 'github.com/team/demo')
  assert.equal(gitlab, 'gitlab.com/team/demo')
  assert.equal(nested, 'gitlab.com/platform/backend/service')
  assert.equal(new Set([github, gitlab, ghe]).size, 3)
  assert.notEqual(prCacheKey(github, 7), prCacheKey(gitlab, 7))
  assert.notEqual(listCacheKey(github, 'open', '', 60), listCacheKey(gitlab, 'open', '', 60))
  // Dropping a repository drops only its own entries.
  assert.equal(repoOfKey(prCacheKey(nested, 3)), nested)
  assert.equal(repoOfKey(listCacheKey(gitlab, 'open', 'x', 10)), gitlab)
  const cache = new TtlCache<string>()
  cache.set(prCacheKey(github, 7), 'gh')
  cache.set(prCacheKey(gitlab, 7), 'gl')
  cache.deleteWhere((k) => repoOfKey(k) === github)
  assert.equal(cache.get(prCacheKey(github, 7)), null)
  assert.equal(cache.get(prCacheKey(gitlab, 7))?.value, 'gl')
})
