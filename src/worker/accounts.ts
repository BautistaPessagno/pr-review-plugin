// Which `gh` login sees each repository. `gh` keeps several logins per host but uses only the
// active one, and GitHub answers 404 for a private repository that login cannot see. The active
// login goes first, then the others; the first that sees the repository is used for its calls.
// Nothing here changes the active login: a token goes only to the child process that needs it.
import { repoSlug, type RepoRef } from '../shared/keys.ts'
import type { Runner } from './exec.ts'

/** How long a repository keeps its login before `gh` is asked again. */
export const ACCOUNT_TTL_MS = 5 * 60_000
const TIMEOUT_MS = 15_000
/** The login cannot see the repository; a rate limit or a network failure says nothing about that. */
const NO_ACCESS_RE = /HTTP 40[14]\b|SAML/i

export interface GhAccount {
  login: string
  token: string
}

export interface GhAccountsDeps {
  run: Runner
  gh: () => Promise<string>
  /** The login the user picked for a repository; it wins while it is signed in. */
  chosen?: (ref: RepoRef) => Promise<string | null>
  now?: () => number
}

/** The variable `gh` reads a token from: GitHub Enterprise Server hosts have their own. */
export function tokenEnv(host: string, token: string): Record<string, string> {
  return host === 'github.com' || host.endsWith('.ghe.com') ? { GH_TOKEN: token } : { GH_ENTERPRISE_TOKEN: token }
}

export class GhAccounts {
  private readonly cache = new Map<string, { at: number; account: Promise<GhAccount | null> }>()
  private readonly deps: GhAccountsDeps

  constructor(deps: GhAccountsDeps) {
    this.deps = deps
  }

  /** The login to use for a repository, or null to leave it to `gh`. Never rejects. */
  forRepo(ref: RepoRef): Promise<GhAccount | null> {
    const now = (this.deps.now ?? Date.now)()
    const key = repoSlug(ref).toLowerCase()
    const hit = this.cache.get(key)
    if (hit && now - hit.at < ACCOUNT_TTL_MS) return hit.account
    // No answer is not kept, so Retry works right after `gh auth login`.
    const account = this.find(ref).catch(() => {
      if (this.cache.get(key)?.account === account) this.cache.delete(key)
      return null
    })
    this.cache.set(key, { at: now, account })
    return account
  }

  /** Asks again next time: another login was picked. */
  forget(ref: RepoRef): void {
    this.cache.delete(repoSlug(ref).toLowerCase())
  }

  /** The host's logins, the active one first. */
  async names(host: string): Promise<string[]> {
    const { active, others } = await this.logins(host)
    return [...(active ? [active] : []), ...others]
  }

  /** The environment that makes `gh` use the repository's login; undefined to leave it to `gh`. */
  async env(ref: RepoRef): Promise<Record<string, string> | undefined> {
    const account = await this.forRepo(ref)
    return account ? tokenEnv(ref.host, account.token) : undefined
  }

  /** The working logins of a host with their tokens, the active one first. */
  async all(host: string): Promise<GhAccount[]> {
    const accounts = await Promise.all((await this.names(host)).map((login) => this.account(host, login).catch(() => null)))
    return accounts.filter((a): a is GhAccount => a !== null)
  }

  private async gh(args: string[], env?: Record<string, string>): Promise<string> {
    const { stdout } = await this.deps.run(await this.deps.gh(), args, { timeoutMs: TIMEOUT_MS, ...(env ? { env } : {}) })
    return stdout.trim()
  }

  private async logins(host: string): Promise<{ active: string | undefined; others: string[] }> {
    const out = await this.gh(['auth', 'status', '--hostname', host, '--json', 'hosts'])
    const { hosts } = JSON.parse(out) as { hosts?: Record<string, { login?: string; active?: boolean; state?: string }[]> }
    const rows = hosts?.[host] ?? []
    const active = rows.find((r) => r.active)?.login
    const others = [...new Set(rows.filter((r) => r.state === 'success' && r.login && r.login !== active).map((r) => r.login as string))]
    return { active, others }
  }

  private async account(host: string, login: string): Promise<GhAccount> {
    const token = await this.gh(['auth', 'token', '--hostname', host, '--user', login])
    if (!token) throw new Error(`gh has no token for ${login}`)
    return { login, token }
  }

  private async sees(ref: RepoRef, env?: Record<string, string>): Promise<boolean> {
    try {
      await this.gh(['api', '--hostname', ref.host, `repos/${ref.owner}/${ref.repo}`, '--jq', '.full_name'], env)
      return true
    } catch (error) {
      if (NO_ACCESS_RE.test((error as Error).message)) return false
      throw error
    }
  }

  /** Rejects when no login is known to see the repository. */
  private async find(ref: RepoRef): Promise<GhAccount | null> {
    const { active, others } = await this.logins(ref.host)
    const chosen = await this.deps.chosen?.(ref)
    if (chosen && (chosen === active || others.includes(chosen))) return this.account(ref.host, chosen)
    // By name, not as "the active one": `gh auth switch` may change that while the answer is kept.
    if (!others.length || (await this.sees(ref))) return active ? await this.account(ref.host, active).catch(() => null) : null
    for (const login of others) {
      const account = await this.account(ref.host, login).catch(() => null)
      if (account && (await this.sees(ref, tokenEnv(ref.host, account.token)).catch(() => false))) return account
    }
    throw new Error(`no gh login sees ${repoSlug(ref)}`)
  }
}
