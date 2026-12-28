// Picking the `gh` login that sees a repository: order, fallbacks, what is kept and what is not.
import { assert, test } from 'orca/testing'
import { ACCOUNT_TTL_MS, GhAccounts, tokenEnv } from './accounts.ts'
import type { RunOptions } from './exec.ts'

const REF = { host: 'github.com', owner: 'acme', repo: 'secret' }

/** A `gh` with these logins (the first is active); `sees` says which of them reach the repo. */
function fakeGh(logins: string[], sees: string[], options: { probeError?: string; host?: string; chosen?: string } = {}) {
  const host = options.host ?? 'github.com'
  const state = { logins, sees, now: 0, calls: [] as string[] }
  const run = async (_file: string, args: readonly string[], opts: RunOptions = {}) => {
    const token = opts.env?.GH_TOKEN ?? opts.env?.GH_ENTERPRISE_TOKEN
    const login = token ? token.replace('token-', '') : state.logins[0]
    const line = args.join(' ')
    if (line === `auth status --hostname ${host} --json hosts`) {
      state.calls.push('status')
      return { stdout: JSON.stringify({ hosts: { [host]: state.logins.map((l, i) => ({ login: l, active: i === 0, state: 'success' })) } }), stderr: '' }
    }
    if (line.startsWith(`auth token --hostname ${host} --user `)) return { stdout: `token-${args.at(-1)}\n`, stderr: '' }
    if (line === `api --hostname ${host} repos/acme/secret --jq .full_name`) {
      state.calls.push(`probe ${login}`)
      if (options.probeError) throw new Error(options.probeError)
      if (state.sees.includes(login)) return { stdout: 'acme/secret\n', stderr: '' }
      throw new Error('gh api failed: gh: Not Found (HTTP 404)')
    }
    throw new Error(`unexpected command: ${line}`)
  }
  return { state, accounts: new GhAccounts({ run, gh: async () => 'gh', chosen: async () => options.chosen ?? null, now: () => state.now }) }
}

test('one login: never probes', async () => {
  const { state, accounts } = fakeGh(['work'], [])
  assert.equal((await accounts.forRepo(REF))?.login, 'work')
  assert.deepEqual(state.calls, ['status'])
})

test('the active login wins when it sees the repository', async () => {
  const { state, accounts } = fakeGh(['work', 'personal'], ['work', 'personal'])
  assert.deepEqual(await accounts.env(REF), { GH_TOKEN: 'token-work' })
  assert.deepEqual(state.calls, ['status', 'probe work'])
})

test('`gh auth switch` does not change the login a repository keeps', async () => {
  const { state, accounts } = fakeGh(['work', 'personal'], ['work'])
  await accounts.forRepo(REF)
  state.logins = ['personal', 'work']
  assert.deepEqual(await accounts.env(REF), { GH_TOKEN: 'token-work' })
  assert.deepEqual((await accounts.all('github.com')).map((a) => a.login), ['personal', 'work'])
})

test('a picked login wins, even over the active one, while it is signed in', async () => {
  const { state, accounts } = fakeGh(['work', 'personal'], ['work', 'personal'], { chosen: 'personal' })
  assert.equal((await accounts.forRepo(REF))?.login, 'personal')
  state.logins = ['work', 'client']
  accounts.forget(REF)
  assert.equal((await accounts.forRepo(REF))?.login, 'work')
})

test('else the first other login that sees it, shared and kept for a while', async () => {
  const { state, accounts } = fakeGh(['work', 'client', 'personal'], ['personal'])
  const [a, b] = await Promise.all([accounts.forRepo(REF), accounts.forRepo({ ...REF, owner: 'Acme' })])
  assert.deepEqual(a, { login: 'personal', token: 'token-personal' })
  assert.equal(b, a)
  assert.deepEqual(await accounts.env(REF), { GH_TOKEN: 'token-personal' })
  const once = ['status', 'probe work', 'probe client', 'probe personal']
  assert.deepEqual(state.calls, once)
  state.now = ACCOUNT_TTL_MS
  await accounts.forRepo(REF)
  assert.deepEqual(state.calls, [...once, ...once])
})

test('no login sees it: the active one, asked again next time', async () => {
  const { state, accounts } = fakeGh(['work', 'client'], [])
  assert.equal(await accounts.forRepo(REF), null)
  state.logins = ['work', 'client', 'personal']
  state.sees = ['personal']
  assert.equal((await accounts.forRepo(REF))?.login, 'personal')
})

test('a rate limit or a network failure never changes the login', async () => {
  for (const probeError of ['gh: API rate limit exceeded (HTTP 403)', 'gh: error connecting to api.github.com']) {
    const { state, accounts } = fakeGh(['work', 'personal'], ['personal'], { probeError })
    assert.equal(await accounts.forRepo(REF), null)
    assert.deepEqual(state.calls, ['status', 'probe work'])
  }
})

test('a gh without `auth status --json` keeps the active login', async () => {
  const accounts = new GhAccounts({ run: async () => { throw new Error('unknown flag: --json') }, gh: async () => 'gh' })
  assert.equal(await accounts.forRepo(REF), null)
})

test('GitHub Enterprise Server reads its own token variable', async () => {
  const { accounts } = fakeGh(['work', 'personal'], ['personal'], { host: 'git.acme.com' })
  assert.deepEqual(await accounts.env({ ...REF, host: 'git.acme.com' }), { GH_ENTERPRISE_TOKEN: 'token-personal' })
  assert.deepEqual(tokenEnv('acme.ghe.com', 'x'), { GH_TOKEN: 'x' })
})
