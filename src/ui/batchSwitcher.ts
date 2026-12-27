// The Batch PR Switcher: on a PR opened in place from a Batch Hub, `‹  2 / 8 · repo#412 ▾  ›` in
// the header moves through the group without going back to the list. The centre button opens a
// compact list of every PR in the group (searchable when it is long) with its state, checks and
// review; ↑ / ↓ / Enter drive it, Esc or a click outside closes it. The Batch Hub owns one switcher
// and hands it to every PR view it opens, so the element (and an open list) survives the jump.
import type { BatchItem, BatchPr, ChecksSummary, PrSummary } from '../protocol.ts'
import { prStatus } from '../shared/approvals.ts'
import { t } from '../shared/i18n.ts'
import { batchPrSlug } from '../shared/keys.ts'
import { batchPosition, itemKey, stepBatch, switcherKey, switcherMatches } from './batchModel.ts'
import { h, icon, replace } from './dom.ts'
import { stateIcon } from './prView.ts'

export interface BatchSwitcherOptions {
  prs: () => readonly BatchPr[]
  items: () => ReadonlyMap<string, BatchItem>
  /** The PR open in place. */
  current: () => BatchPr | null
  /** Opens a PR of the group in place. */
  go: (p: BatchPr) => void
  /** Hovering or focusing a way to a PR: the hub asks the worker for it ahead, so the jump is instant. */
  warm?: (p: BatchPr) => void
}

// ------------------------------------------------------------------ the repo badge
// The repo name on a stable hue, the same in the Batch Hub rows, its repo filter and here.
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

/** The list grows a search field from this many PRs. */
export const SWITCHER_SEARCH_FROM = 7

let seq = 0

/** `repo#412`: how a PR is named in the switcher. */
export function switcherRef(p: BatchPr): string {
  return `${p.repo}#${p.number}`
}

export class BatchSwitcher {
  readonly el: HTMLElement
  private readonly opts: BatchSwitcherOptions
  private readonly prevBtn: HTMLButtonElement
  private readonly nextBtn: HTMLButtonElement
  private readonly mainBtn: HTMLButtonElement
  private readonly anchor: HTMLElement
  private readonly uid = `bsw-${++seq}`
  private pop: HTMLElement | null = null
  private list: HTMLElement | null = null
  private input: HTMLInputElement | null = null
  private open = false
  private compact = false
  private query = ''
  private shown: BatchPr[] = []
  private active = -1

  constructor(opts: BatchSwitcherOptions) {
    this.opts = opts
    this.prevBtn = h('button', {
      type: 'button',
      class: 'icon-btn sm bsw-step',
      onClick: () => this.step(-1),
      onMouseEnter: () => this.warmStep(-1),
      onFocus: () => this.warmStep(-1)
    }) as HTMLButtonElement
    this.nextBtn = h('button', {
      type: 'button',
      class: 'icon-btn sm bsw-step',
      onClick: () => this.step(1),
      onMouseEnter: () => this.warmStep(1),
      onFocus: () => this.warmStep(1)
    }) as HTMLButtonElement
    this.mainBtn = h('button', {
      type: 'button',
      class: 'btn btn-xs btn-ghost bsw-main',
      'aria-haspopup': 'listbox',
      'aria-expanded': 'false',
      onClick: () => this.toggle(),
      onKeyDown: (e: KeyboardEvent) => {
        // ↓ on the closed button opens the list, like a select.
        if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && !this.open) {
          e.preventDefault()
          this.show()
        }
      }
    }) as HTMLButtonElement
    replace(this.prevBtn, icon('chevron-left', 14))
    replace(this.nextBtn, icon('chevron-right', 14))
    this.anchor = h('div', { class: 'pop-anchor bsw-anchor' }, this.mainBtn)
    this.el = h('div', { class: 'batch-switch', role: 'group', 'aria-label': t('switcher.label') }, this.prevBtn, this.anchor, this.nextBtn)
    this.paint()
  }

  /** Called by the header on every redraw. */
  setCompact(compact: boolean): void {
    if (compact === this.compact) return
    this.compact = compact
    this.paint()
  }

  /** The group, its rows or the open PR changed: repaint the buttons and an open list. */
  refresh(): void {
    this.paint()
    if (this.open) this.renderList()
  }

  /** Re-attaching the element blurs what had focus in it: answers a function that puts it back. */
  keepFocus(): () => void {
    const active = document.activeElement
    if (!(active instanceof HTMLElement) || !this.el.contains(active)) return () => undefined
    const range = active instanceof HTMLInputElement ? [active.selectionStart, active.selectionEnd] : null
    return () => {
      if (!active.isConnected || document.activeElement === active) return
      active.focus({ preventScroll: true })
      if (range && active instanceof HTMLInputElement && range[0] !== null && range[1] !== null) active.setSelectionRange(range[0], range[1])
    }
  }

  close(): void {
    if (!this.open) return
    this.open = false
    this.pop?.remove()
    this.pop = null
    this.list = null
    this.input = null
    this.query = ''
    this.active = -1
    this.paint()
    document.removeEventListener('mousedown', this.onOutside, true)
    document.removeEventListener('keydown', this.onKey, true)
  }

  dispose(): void {
    this.close()
  }

  // ------------------------------------------------------------------ buttons

  private paint(): void {
    const prs = this.opts.prs()
    const pos = batchPosition(prs, this.opts.current())
    const current = pos.index >= 0 ? prs[pos.index] : this.opts.current()
    const count = `${pos.index >= 0 ? pos.index + 1 : '–'} / ${pos.total}`
    const ref = current ? switcherRef(current) : ''
    replace(
      this.mainBtn,
      h('span', { class: 'bsw-count mono' }, count),
      !this.compact && current ? h('span', { class: 'bsw-sep muted' }, '·') : null,
      !this.compact && current ? h('span', { class: 'bsw-ref mono ellipsis' }, ref) : null,
      icon('chevron-down', 12, 'bsw-caret')
    )
    const label = t('switcher.button', { pos: pos.index >= 0 ? pos.index + 1 : '–', n: pos.total, ref })
    this.mainBtn.title = label
    this.mainBtn.setAttribute('aria-label', label)
    this.mainBtn.setAttribute('aria-expanded', this.open ? 'true' : 'false')
    this.mainBtn.classList.toggle('on', this.open)
    if (this.open) this.mainBtn.setAttribute('aria-controls', `${this.uid}-list`)
    else this.mainBtn.removeAttribute('aria-controls')
    this.paintStep(this.prevBtn, pos.prev, t('switcher.prev'), pos.prev ? t('switcher.prevTo', { ref: switcherRef(pos.prev) }) : t('switcher.first'))
    this.paintStep(this.nextBtn, pos.next, t('switcher.next'), pos.next ? t('switcher.nextTo', { ref: switcherRef(pos.next) }) : t('switcher.last'))
  }

  private paintStep(btn: HTMLButtonElement, to: BatchPr | null, aria: string, title: string): void {
    btn.disabled = !to
    btn.title = title
    btn.setAttribute('aria-label', to ? title : aria)
  }

  private step(delta: number): void {
    const to = stepBatch(this.opts.prs(), this.opts.current(), delta)
    if (!to) return
    const btn = delta < 0 ? this.prevBtn : this.nextBtn
    const hadFocus = document.activeElement === btn
    this.close()
    this.opts.go(to)
    this.paint()
    // The header is redrawn for the new PR: keep the keyboard on the same arrow (or on the
    // centre button once the arrow hit an end).
    if (hadFocus) this.refocus(btn.disabled ? this.mainBtn : btn)
  }

  private warmStep(delta: number): void {
    const to = stepBatch(this.opts.prs(), this.opts.current(), delta)
    if (to) this.opts.warm?.(to)
  }

  private refocus(el: HTMLElement): void {
    let tries = 0
    const again = () => {
      if (el.isConnected) el.focus({ preventScroll: true })
      else if (++tries < 20) requestAnimationFrame(again)
    }
    requestAnimationFrame(again)
  }

  // ------------------------------------------------------------------ the list

  private toggle(): void {
    if (this.open) this.close()
    else this.show()
  }

  private show(): void {
    if (this.open) return
    this.open = true
    this.query = ''
    this.paint()
    this.renderPop()
    document.addEventListener('mousedown', this.onOutside, true)
    document.addEventListener('keydown', this.onKey, true)
    requestAnimationFrame(() => (this.input ?? this.list)?.focus({ preventScroll: true }))
  }

  private onOutside = (e: MouseEvent): void => {
    const target = e.target as Node | null
    if (target && (this.anchor.contains(target) || (target instanceof Element && target.closest('.toasts')))) return
    this.close()
  }

  /** Esc closes from anywhere; the list keys work while the focus is in the switcher. */
  private onKey = (e: KeyboardEvent): void => {
    if (!this.open) return
    const target = e.target as Node | null
    const inside = Boolean(target && this.anchor.contains(target))
    if (e.key !== 'Escape' && !inside) return
    // Home / End move the caret in the search field.
    if ((e.key === 'Home' || e.key === 'End') && target instanceof HTMLInputElement) return
    if (e.isComposing) return
    const action = switcherKey(e.key, this.active, this.shown.length)
    if (!action) return
    e.preventDefault()
    e.stopPropagation()
    if (action.kind === 'close') {
      this.close()
      this.mainBtn.focus({ preventScroll: true })
    } else if (action.kind === 'move') this.setActive(action.active, true)
    else this.pick(this.shown[action.active])
  }

  private pick(p: BatchPr | undefined): void {
    if (!p) return
    const current = this.opts.current()
    const same = current && itemKey(batchPrSlug(current), current.number) === itemKey(batchPrSlug(p), p.number)
    this.close()
    if (!same) {
      this.opts.go(p)
      this.paint()
    }
    this.refocus(this.mainBtn)
  }

  private renderPop(): void {
    const many = this.opts.prs().length >= SWITCHER_SEARCH_FROM
    this.input = many
      ? (h('input', {
          class: 'input bsw-search',
          type: 'search',
          value: this.query,
          placeholder: t('switcher.search'),
          'aria-label': t('switcher.search'),
          'aria-controls': `${this.uid}-list`,
          spellcheck: 'false',
          autocomplete: 'off',
          onInput: (e: Event) => {
            this.query = (e.target as HTMLInputElement).value
            this.active = -1
            this.renderList()
          }
        }) as HTMLInputElement)
      : null
    this.list = h('div', {
      class: 'bsw-list',
      id: `${this.uid}-list`,
      role: 'listbox',
      tabindex: many ? -1 : 0,
      'aria-label': t('switcher.label')
    })
    const pop = h(
      'div',
      { class: 'pop bsw-pop' },
      this.input ? h('div', { class: 'field bsw-field' }, icon('search', 13), this.input) : null,
      this.list
    )
    if (this.pop) this.pop.replaceWith(pop)
    else this.anchor.append(pop)
    this.pop = pop
    this.renderList()
    this.keepInView(pop)
  }

  /** A narrow pane: the list slides left so its right edge stays on screen. */
  private keepInView(pop: HTMLElement): void {
    const over = pop.getBoundingClientRect().right - (window.innerWidth - 8)
    if (over > 0) pop.style.left = `${parseFloat(getComputedStyle(pop).left) - over}px`
  }

  private renderList(): void {
    const list = this.list
    if (!list) return
    const prs = this.opts.prs()
    const items = this.opts.items()
    const current = this.opts.current()
    const currentKey = current ? itemKey(batchPrSlug(current), current.number) : ''
    this.shown = this.query.trim() ? switcherMatches(prs, items, this.query) : [...prs]
    if (this.active < 0 || this.active >= this.shown.length) {
      // Open on the current PR; while searching, on the first match.
      const at = this.query.trim() ? 0 : this.shown.findIndex((p) => itemKey(batchPrSlug(p), p.number) === currentKey)
      this.active = this.shown.length ? Math.max(0, at) : -1
    }
    if (!this.shown.length) {
      replace(list, h('div', { class: 'bsw-empty small muted' }, t('switcher.none', { q: this.query.trim() })))
      list.removeAttribute('aria-activedescendant')
      this.input?.removeAttribute('aria-activedescendant')
      return
    }
    replace(
      list,
      this.shown.map((p, i) => {
        const key = itemKey(batchPrSlug(p), p.number)
        return this.rowEl(p, i, items.get(key), key === currentKey)
      })
    )
    this.setActive(this.active, true)
  }

  private rowEl(p: BatchPr, index: number, item: BatchItem | undefined, isCurrent: boolean): HTMLElement {
    const pr = item?.pr
    const slug = batchPrSlug(p)
    return h(
      'div',
      {
        class: `bsw-row${isCurrent ? ' current' : ''}${item && !pr ? ' error' : ''}`,
        id: `${this.uid}-row-${index}`,
        role: 'option',
        'aria-selected': isCurrent ? 'true' : 'false',
        title: pr?.title ?? item?.error ?? switcherRef(p),
        onMouseDown: (e: MouseEvent) => e.preventDefault(),
        onMouseEnter: () => {
          this.setActive(index, false)
          this.opts.warm?.(p)
        },
        onClick: () => this.pick(p)
      },
      pr ? stateIcon(pr, 14) : item ? icon('warning', 14, 'c-red') : h('span', { class: 'spinner sm bsw-wait', 'aria-label': t('switcher.loading') }),
      repoChip(slug),
      h('span', { class: 'bsw-num mono' }, `#${p.number}`),
      h(
        'span',
        { class: `bsw-title ellipsis${pr ? '' : ' muted'}` },
        pr ? pr.title : item ? (item.error ?? '') : h('span', { class: 'skeleton bsw-sk' })
      ),
      h('span', { class: 'bsw-signals' }, pr ? checksIcon(pr.checks) : null, pr ? reviewIcon(pr) : null),
      h('span', { class: 'bsw-check', title: isCurrent ? t('switcher.current') : undefined }, isCurrent ? icon('check', 13) : null)
    )
  }

  private setActive(index: number, scroll: boolean): void {
    const list = this.list
    if (!list) return
    this.active = index
    let activeEl: HTMLElement | null = null
    for (const row of Array.from(list.children)) {
      const on = row.id === `${this.uid}-row-${index}`
      row.classList.toggle('active', on)
      if (on) activeEl = row as HTMLElement
    }
    if (activeEl) {
      list.setAttribute('aria-activedescendant', activeEl.id)
      this.input?.setAttribute('aria-activedescendant', activeEl.id)
      if (scroll) activeEl.scrollIntoView({ block: 'nearest' })
      const p = this.shown[index]
      if (p && scroll) this.opts.warm?.(p)
    }
  }
}

/** The checks as one small icon: ✓ passing, ✕ failing, • running. */
function checksIcon(checks: ChecksSummary): HTMLElement | null {
  if (checks.state === 'none') return null
  const [name, tone] = checks.state === 'success' ? ['check', 'tone-success'] : checks.state === 'failure' ? ['x', 'tone-failure'] : ['dot', 'tone-pending']
  const title = t('checks.summary', { passed: checks.passed, failed: checks.failed, pending: checks.pending, skipped: checks.skipped })
  return h('span', { class: `bsw-sig ${tone}`, title, 'aria-label': title }, icon(name, 12))
}

/** The review as one small icon, the same colours as the header's review badge. */
function reviewIcon(pr: PrSummary): HTMLElement | null {
  if (pr.state !== 'OPEN') return null
  const info = prStatus(pr).review
  if (!info) return null
  const look = {
    changes: { tone: 'tone-failure', ic: 'review', label: t('pr.changesRequested') },
    approved: { tone: 'tone-success', ic: 'check-circle', label: t('pr.approved') },
    requested: { tone: 'tone-pending', ic: 'eye', label: t('pr.reviewRequested') },
    required: { tone: 'tone-pending', ic: 'eye', label: t('pr.reviewRequired') }
  }[info.kind]
  const title = info.title || look.label
  return h('span', { class: `bsw-sig ${look.tone}`, title, 'aria-label': look.label }, icon(look.ic, 12))
}
