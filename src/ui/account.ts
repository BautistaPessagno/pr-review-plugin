// The signed-in account a repository uses, shown as text that turns into a selector on hover.
// Picking one keeps it for that repository; the active `gh` account never changes.
import type { RepoAccount } from '../protocol.ts'
import { t } from '../shared/i18n.ts'
import { errorText, request, toast } from './bridge.ts'
import { avatar, h, icon, replace } from './dom.ts'

export class AccountPicker {
  readonly el: HTMLElement = h('span', { class: 'account' })
  private readonly sub: { dispose(): void }
  private repo = ''
  private seq = 0

  /** `onChange`: the shown repository now uses another account, picked here or in another tab. */
  constructor(onChange: () => void) {
    this.sub = orca.plugin.on('account.changed', ({ repo }) => {
      if (repo.toLowerCase() !== this.repo.toLowerCase()) return
      void this.load(this.repo)
      onChange()
    })
  }

  dispose(): void {
    this.sub.dispose()
  }

  async load(repo: string): Promise<void> {
    if (repo !== this.repo) replace(this.el) // never another repository's account
    this.repo = repo
    const seq = ++this.seq
    const account = await request('repo.account', { repo }, { timeoutMs: 45_000 }).catch(() => null)
    if (seq === this.seq) this.render(account)
  }

  private render(account: RepoAccount | null): void {
    const login = account?.login
    if (!account || !login) return replace(this.el)
    const title = t('account.title', { login })
    const face = avatar(login, 16)
    face.title = title
    if (account.logins.length < 2) return replace(this.el, face, h('span', { class: 'ellipsis', title }, `@${login}`))
    const select = h(
      'select',
      { class: 'account-select', title, 'aria-label': title },
      h('option', { value: '' }, account.chosen ? t('account.auto') : `@${login}`),
      account.logins.filter((l) => l !== login || account.chosen).map((l) => h('option', { value: l }, `@${l}`))
    ) as HTMLSelectElement
    select.value = account.chosen ?? ''
    select.addEventListener('change', () => {
      select.disabled = true
      request('repo.setAccount', { repo: this.repo, login: select.value || null }).catch((error) => {
        toast(errorText(error), 'error')
        this.render(account)
      })
    })
    replace(this.el, face, select, icon('chevron-down', 11))
  }
}
