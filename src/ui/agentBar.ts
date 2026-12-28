// The chat's agent + model + effort picker, laid out like Orca's own: one compact trigger, and a
// popover with a search over every agent's models, an agent rail, the agent's models and an
// effort slider. Agents are the CLIs the worker found on this host; models come from each CLI.
import type { AgentChoice, AgentId, AgentInfo, AgentModel } from '../protocol.ts'
import { errorText, load, request, save } from './bridge.ts'
import { t } from '../shared/i18n.ts'
import { h, icon, replace, scrollWithin } from './dom.ts'
import {
  AGENT_PREFS_KEY,
  agentRows,
  choiceLabel,
  effortIndex,
  effortLabel,
  effortOptions,
  isModelText,
  railStep,
  resolveChoice,
  sanitizePrefs,
  searchRows,
  shortEffort,
  stepAt,
  stepForKey,
  type AgentPrefs,
  type PickerRow
} from './agentPrefs.ts'

// The agent logos Orca shows in its own picker, tabs and chats, so an agent looks the same here.
// Copied from Orca (https://github.com/stablyai/orca, MIT, Copyright (c) 2026 Lovecast Inc.):
// Claude and OpenAI from src/renderer/src/components/status-bar/accounts/provider-icons.tsx,
// Antigravity and Devin from src/shared/agent-icons/*.png. The marks belong to their owners.
const CLAUDE =
  'M4.709 15.955l4.72-2.647.08-.23-.08-.128H9.2l-.79-.048-2.698-.073-2.339-.097-2.266-.122-.571-.121L0 11.784l.055-.352.48-.321.686.06 1.52.103 2.278.158 1.652.097 2.449.255h.389l.055-.157-.134-.098-.103-.097-2.358-1.596-2.552-1.688-1.336-.972-.724-.491-.364-.462-.158-1.008.656-.722.881.06.225.061.893.686 1.908 1.476 2.491 1.833.365.304.145-.103.019-.073-.164-.274-1.355-2.446-1.446-2.49-.644-1.032-.17-.619a2.97 2.97 0 01-.104-.729L6.283.134 6.696 0l.996.134.42.364.62 1.414 1.002 2.229 1.555 3.03.456.898.243.832.091.255h.158V9.01l.128-1.706.237-2.095.23-2.695.08-.76.376-.91.747-.492.584.28.48.685-.067.444-.286 1.851-.559 2.903-.364 1.942h.212l.243-.242.985-1.306 1.652-2.064.73-.82.85-.904.547-.431h1.033l.76 1.129-.34 1.166-1.064 1.347-.881 1.142-1.264 1.7-.79 1.36.073.11.188-.02 2.856-.606 1.543-.28 1.841-.315.833.388.091.395-.328.807-1.969.486-2.309.462-3.439.813-.042.03.049.061 1.549.146.662.036h1.622l3.02.225.79.522.474.638-.079.485-1.215.62-1.64-.389-3.829-.91-1.312-.329h-.182v.11l1.093 1.068 2.006 1.81 2.509 2.33.127.578-.322.455-.34-.049-2.205-1.657-.851-.747-1.926-1.62h-.128v.17l.444.649 2.345 3.521.122 1.08-.17.353-.608.213-.668-.122-1.374-1.925-1.415-2.167-1.143-1.943-.14.08-.674 7.254-.316.37-.729.28-.607-.461-.322-.747.322-1.476.389-1.924.315-1.53.286-1.9.17-.632-.012-.042-.14.018-1.434 1.967-2.18 2.945-1.726 1.845-.414.164-.717-.37.067-.662.401-.589 2.388-3.036 1.44-1.882.93-1.086-.006-.158h-.055L4.132 18.56l-1.13.146-.487-.456.061-.746.231-.243 1.908-1.312-.006.006z'
const OPENAI =
  'M9.205 8.658v-2.26c0-.19.072-.333.238-.428l4.543-2.616c.619-.357 1.356-.523 2.117-.523 2.854 0 4.662 2.212 4.662 4.566 0 .167 0 .357-.024.547l-4.71-2.759a.797.797 0 00-.856 0l-5.97 3.473zm10.609 8.8V12.06c0-.333-.143-.57-.429-.737l-5.97-3.473 1.95-1.118a.433.433 0 01.476 0l4.543 2.617c1.309.76 2.189 2.378 2.189 3.948 0 1.808-1.07 3.473-2.76 4.163zM7.802 12.703l-1.95-1.142c-.167-.095-.239-.238-.239-.428V5.899c0-2.545 1.95-4.472 4.591-4.472 1 0 1.927.333 2.712.928L8.23 5.067c-.285.166-.428.404-.428.737v6.898zM12 15.128l-2.795-1.57v-3.33L12 8.658l2.795 1.57v3.33L12 15.128zm1.796 7.23c-1 0-1.927-.332-2.712-.927l4.686-2.712c.285-.166.428-.404.428-.737v-6.898l1.974 1.142c.167.095.238.238.238.428v5.233c0 2.545-1.974 4.472-4.614 4.472zm-5.637-5.303l-4.544-2.617c-1.308-.761-2.188-2.378-2.188-3.948A4.482 4.482 0 014.21 6.327v5.423c0 .333.143.571.428.738l5.947 3.449-1.95 1.118a.432.432 0 01-.476 0zm-.262 3.9c-2.688 0-4.662-2.021-4.662-4.519 0-.19.024-.38.047-.57l4.686 2.71c.286.167.571.167.856 0l5.97-3.448v2.26c0 .19-.07.333-.237.428l-4.543 2.616c-.619.357-1.356.523-2.117.523zm5.899 2.83a5.947 5.947 0 005.827-4.756C22.287 18.339 24 15.84 24 13.296c0-1.665-.713-3.282-1.998-4.448.119-.5.19-.999.19-1.498 0-3.401-2.759-5.947-5.946-5.947-.642 0-1.26.095-1.88.31A5.962 5.962 0 0010.205 0a5.947 5.947 0 00-5.827 4.757C1.713 5.447 0 7.945 0 10.49c0 1.666.713 3.283 1.998 4.448-.119.5-.19 1-.19 1.499 0 3.401 2.759 5.946 5.946 5.946.642 0 1.26-.095 1.88-.309a5.96 5.96 0 004.162 1.713z'
const ANTIGRAVITY =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAABACAMAAACdt4HsAAABYlBMVEVHcEw5iPw2i/IziPztaDo3ifeJwGA6iPhkhug3ifjtVEg6ivgujO00h/8wivRztHQ0iftrgdLrhy41ifA0iPs+mMJNrp7rWEgwifjgryrcVmJ4wXDiUlmPeMCGxWK3w0FhprPZVmJato0pktxVjflCqKqjbqeLxWKQeL/opSZBp6z1Uj3Xuy01ifwwiPg1h/87if8wh/wvivRCiv4vi+8zktxNjPsvjek1ltEwj+Q5nMTwV0BDpK9Rg+hZifJ5e8tMq6C7ZHk+h/k2h/nOW2lXsJBAn7mGdrx1vG9dgd1Jh/SebZ3lU07meDlitoKuZo1kfszdWlOgvlBWk69wgttBhe/Ia14/iOTaZ01Cj87gpSxzfbOHdqeVcaxMh9O7uz90loxwiKFah77GelWfrVdToKGSe4uud2+kcIXlky6Sm22+qENyp37Mh0iHq2pfpo6tmVeuh2LSszGJhonJlkKWi3VeO12PAAAALXRSTlMARBro/o/8f/1lxVMt8q79vAf6/cv6i23YVBo4QcePmg6TzuC5S3QaM6re4bufpM1dAAADxklEQVRYhZ2X+T9iURTAXz2VVIQYxowxY4wxM7wShWwVSrIvlchStopR+P/n3O0t3tqcH933/d5zzj339sFxBjE40dOz3dbxwegbI/z09AEE221tsf9STJyC4IEIYh2t83+aTVEAht+t8l+aRPC4TVJoNYfBi4tms3b6+voIhjw2fG1JcAFRq9WwoJxv2wdB7GMrBcgE5e18Pr8fy7ZSxPgBRKVSe35+fmyUy2VsiMU+WU8A85UKCBpIcAKCbDZrOYURkkDlqfpcbSDDyUl+HxmspjB84HQ6nyCq1epbo3F3d0INVlNwyniIO2RYW0OGbkv8kNOZTnd1ddXr9cvLt5e3WzDEicHanRjGfB3zl5cvL7e39/fxeBwMFmvA/E79LwQIrmSGtX0rwzSUTqd3dtYBv7k5PLyCOEOGXWywUEP3MObXAUcCMBSvzs62qMFKDV0if4ji+rpYLIJhaxcbzPlxzK+uLi5ubBz2AS8z7MbXzGepX+L7+gqFAjLsIcM5TsL8Un9T8oVSqbS3t7dSTFGDqYDxCwtzc8DnmCGVOscGs4MckvjC3OzsbC6XWyqVNsFAFLs/zFog7Y/w+RwyLG1Khs9mLZDx8/PRaDSHFZugoAZjvlvOR6Mzvb29x8fHS0s4CWRInf80FIwp+RlqOMaGoxWkMG5Cv5Kfnp5KJpMJ0QCKlHETfsl5wKeQIJkARYYYQGHEj0j8DOGxAAyZDBja25HAqAlj8v0RHgqFiAAZlrHhyGXUAjUPIYiG5XZQGDWhT1F/iPKCMCk3tOs/rXbF/qGQz+9wu12dvDAZDCbCCSRACpuuwE3nj/C8h/3dFhCCwWA4HIlEkMGhK+iU56/4zI0F4Qwx6AogAbw/4t3KJRsxkBzsOrxXxqvOSm5wa9EQDjpAwHeqV11YgAyR7zqCUfEAfFrLAZZCJKJ9kHapgZoHZReLiHi01jmX2AC/doYu0aBdwyi7QSG9LvvENmiterUnQB50GsLaNTjEG6A/6zwzaBXJTlA9AlLYBGYYUa15WAJJfZ7jBphBvcsAK0BvzHB4BWRACtUKK4A34jnOzwzv9/GzBPQvOw67QA3vNvIyPmDMw2ERQTCsPMkA8NPoDdObISl8NAdFCh46gkZHyMImCEQh/7aX8gPmPLxbzCBl20l+RKwUwIpACrFfbsZr31JVeAVqoJfGy34E9F/bd+GhBgEPg53xGs+YXriYAU0NT/PXeUW0w8EM3Zyr9f3lOTg4fqq1+lm4icDHEd7kBmiFF58mz9n40IDL2r8yqiQCvN/+D+aPcPZ+RgT3AAAAAElFTkSuQmCC'
const DEVIN =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAABACAMAAACdt4HsAAAAS1BMVEVHcEwOEBUOEBX///8OEBUOEBUOEBUOEBUOEBUOEBUAAAMGCQ8mKCtUVVf7+/zw8PFAQUOhoaLQ0NDe39+0tLVrbG6Sk5SGh4h8fX/5B65SAAAACnRSTlMAmv//NfyczF4i3263WgAAAaBJREFUWIXNl+2ugyAMhh045+oXioL3f6UHRJ0KBKQ7yd5fy2IfKLSlzbJdZfEkUXoWZWYpf8UZb3rlZ/vHPXOtx8H8fXP5dRPv3T7FXGsjJK2/7CHZ/03LOeTp9oTkGAe0tBMYe0JU/OEAZVbgAEUWGf8+PZFHoA7hnwAVKCEAUI90YFAlAgAE1RpJxCYcAJg6atTK8CZsAAz0I05CBAtQ1fSoJuSFA9D+JKDynmYIIBcAEFF7thICdDokYVb/9e7QDN0C7WQzc/NrciEccdBTnzizCa5IZFsodQO/IGyCA6AycQnmblbeT2eAfauebATRmkO7OBQL0Ahz88DSAcYfkujCxKVxQSYAKnMPvFHbYO19AJBx/XwYB0pvA0AeFj2vr2LR+jwYyrSfxVriRFQoX5KprXUy6WDwlNgQQJh0rsfGUxGiC4qvMv1kTQxcfAhA4FgDuvr2w6LOS+xO9OHX0fm4rrEc9T57spFxTw2NBKh8ZqgGQyOizL/RI6HbPHSjiW510c02vt1HDxzokQc/dOHHPvTgiR99vzB8p4//fwLlLMybayB1AAAAAElFTkSuQmCC'

function logo(agent: AgentId): string {
  switch (agent) {
    case 'claude':
      return `<svg viewBox="0 0 24 24" focusable="false"><path d="${CLAUDE}" fill="#D97757"/></svg>`
    case 'codex':
      return `<svg viewBox="0 0 24 24" focusable="false"><path d="${OPENAI}" fill="currentColor" fill-rule="evenodd"/></svg>`
    case 'agy':
      return `<img src="${ANTIGRAVITY}" alt="">`
    case 'devin':
      return `<img src="${DEVIN}" alt="">`
  }
}

/** An agent's logo, `size` pixels square. */
export function agentGlyph(agent: AgentId, size = 14): HTMLElement {
  return h('span', { class: 'ag-glyph', 'aria-hidden': 'true', style: `width:${size}px;height:${size}px`, html: logo(agent) })
}

// One detection and one model list per frame, shared by every chat view in it.
let agentsJob: Promise<AgentInfo[]> | null = null
const modelJobs = new Map<AgentId, Promise<{ models: AgentModel[]; error?: string }>>()

function fetchAgents(refresh = false): Promise<AgentInfo[]> {
  if (!agentsJob || refresh) {
    agentsJob = request('chat.agents', refresh ? { refresh: true } : {}, { timeoutMs: 30_000 }).then((r) => r.agents)
    agentsJob.catch(() => {
      agentsJob = null
    })
  }
  return agentsJob
}

function fetchModels(agent: AgentId, refresh = false): Promise<{ models: AgentModel[]; error?: string }> {
  let job = modelJobs.get(agent)
  if (!job || refresh) {
    job = request('chat.models', { agent, ...(refresh ? { refresh: true } : {}) }, { timeoutMs: 90_000 }).then((r) => ({
      models: r.models,
      ...(r.error ? { error: r.error } : {})
    }))
    modelJobs.set(agent, job)
    // A failed list is asked again the next time it is needed.
    job.then((r) => r.error && modelJobs.delete(agent)).catch(() => modelJobs.delete(agent))
  }
  return job
}

type Row = PickerRow | { custom: true; agent: AgentId }

const isCustom = (row: Row): row is { custom: true; agent: AgentId } => 'custom' in row

export class AgentBar {
  readonly el: HTMLElement
  /** Called whenever the choice changes (pick, detection, model list). */
  onChange: (() => void) | null = null
  /** Called after a pick closes the popover (the chat puts focus back in its input). */
  onPicked: (() => void) | null = null
  private agents: AgentInfo[] = []
  private models: Partial<Record<AgentId, AgentModel[]>> = {}
  private modelErrors: Partial<Record<AgentId, string>> = {}
  private loading = new Set<AgentId>()
  private prefs: AgentPrefs = sanitizePrefs(null)
  private detectError: string | null = null
  private detected = false
  private disabled = false
  private isOpen = false
  /** The agent whose models the list shows (the rail's pick). */
  private view: AgentId | null = null
  private query = ''
  private active = 0
  private rows: Row[] = []
  private editingCustom = false
  private trigger: HTMLButtonElement
  private pop: HTMLElement
  private search: HTMLInputElement
  private rail: HTMLElement
  private list: HTMLElement
  private foot: HTMLElement

  constructor() {
    this.trigger = h('button', {
      class: 'ap-trigger',
      'aria-haspopup': 'dialog',
      'aria-expanded': 'false',
      onMouseDown: (e: Event) => e.preventDefault(),
      onClick: () => this.toggle()
    }) as HTMLButtonElement
    this.search = h('input', {
      class: 'ap-search-input',
      type: 'text',
      placeholder: t('ag.searchPlaceholder'),
      spellcheck: 'false',
      autocomplete: 'off',
      'aria-label': t('ag.searchAria'),
      'aria-controls': 'ap-list',
      onInput: () => this.onQuery(),
      onKeyDown: (e: KeyboardEvent) => this.onSearchKey(e)
    }) as HTMLInputElement
    this.rail = h('div', { class: 'ap-rail', role: 'tablist', 'aria-orientation': 'vertical', 'aria-label': t('ag.agents') })
    this.list = h('div', { class: 'ap-list', id: 'ap-list', role: 'listbox', 'aria-label': t('ag.models') })
    this.foot = h('div', { class: 'ap-foot' })
    this.pop = h(
      'div',
      { class: 'ap-pop', role: 'dialog', 'aria-label': t('ag.popAria'), hidden: true },
      h('div', { class: 'ap-search' }, icon('search', 14, 'ap-search-ico'), this.search),
      h('div', { class: 'ap-body' }, this.rail, this.list),
      this.foot
    )
    this.el = h('div', { class: 'agent-picker' }, this.trigger, this.pop)
    this.renderTrigger()
  }

  async init(): Promise<void> {
    this.prefs = sanitizePrefs(await load<unknown>(AGENT_PREFS_KEY, null))
    await this.detect(false)
  }

  dispose(): void {
    this.close(false)
  }

  /** What the next message (or launch) uses; null until detection (the worker then uses Claude). */
  choice(): AgentChoice | null {
    return resolveChoice(this.prefs, this.agents, this.models)
  }

  label(): string | null {
    const c = this.choice()
    return c ? choiceLabel(c, this.agents, this.models) : null
  }

  /** The agents installed on this host. */
  available(): AgentInfo[] {
    return this.agents.filter((a) => a.available)
  }

  agentLabel(id: AgentId): string {
    return this.agents.find((a) => a.id === id)?.label ?? id
  }

  /** Locks the trigger while a reply streams (a change applies to the next message anyway). */
  setDisabled(disabled: boolean): void {
    if (this.disabled === disabled) return
    this.disabled = disabled
    if (disabled) this.close(false)
    this.renderTrigger()
  }

  toggle(): void {
    if (this.isOpen) this.close(true)
    else this.show()
  }

  // ------------------------------------------------------------------ data

  private async detect(refresh: boolean): Promise<void> {
    try {
      this.agents = await fetchAgents(refresh)
      this.detectError = null
    } catch (error) {
      this.detectError = errorText(error)
    }
    this.detected = true
    this.renderTrigger()
    if (this.isOpen) this.renderPop()
    this.onChange?.()
    const c = this.choice()
    if (c) void this.loadModels(c.agent, false)
  }

  private async loadModels(agent: AgentId, refresh: boolean): Promise<void> {
    if (this.loading.has(agent) || (!refresh && this.models[agent] && !this.modelErrors[agent])) return
    this.loading.add(agent)
    if (this.isOpen) this.renderList()
    try {
      const out = await fetchModels(agent, refresh)
      this.models[agent] = out.models
      if (out.error) this.modelErrors[agent] = out.error
      else delete this.modelErrors[agent]
    } catch (error) {
      this.modelErrors[agent] = errorText(error)
    }
    this.loading.delete(agent)
    this.renderTrigger()
    if (this.isOpen) {
      this.renderList()
      this.renderFoot()
    }
    this.onChange?.()
  }

  private commit(change: (p: AgentPrefs) => void): void {
    change(this.prefs)
    void save(AGENT_PREFS_KEY, this.prefs)
    this.renderTrigger()
    this.onChange?.()
  }

  private info(id: AgentId | null): AgentInfo | null {
    return id ? (this.agents.find((a) => a.id === id && a.available) ?? null) : null
  }

  // ------------------------------------------------------------------ trigger

  private renderTrigger(): void {
    const btn = this.trigger
    btn.disabled = this.disabled || !this.detected
    btn.classList.toggle('open', this.isOpen)
    btn.setAttribute('aria-expanded', this.isOpen ? 'true' : 'false')
    if (!this.detected) {
      replace(btn, h('span', { class: 'spinner sm' }), h('span', { class: 'ap-t-model dim' }, t('ag.detecting')))
      btn.title = ''
      return
    }
    const c = this.choice()
    if (!c) {
      btn.classList.add('warn')
      replace(btn, icon('warning', 12), h('span', { class: 'ap-t-model' }, t('ag.none')), icon('refresh', 11, 'ap-t-chev'))
      btn.title = this.detectError ?? t('ag.noneTitle')
      btn.onclick = () => void this.detect(true)
      return
    }
    btn.classList.remove('warn')
    btn.onclick = null
    const listed = c.model ? this.models[c.agent]?.find((m) => m.id === c.model) : undefined
    const model = listed?.label ?? c.model ?? 'Default'
    replace(
      btn,
      agentGlyph(c.agent, 12),
      h('span', { class: `ap-t-model${c.model ? '' : ' dim'}` }, model),
      c.effort ? h('span', { class: 'ap-t-effort' }, shortEffort(c.effort)) : null,
      icon('chevron-down', 12, 'ap-t-chev')
    )
    btn.title = t('ag.triggerTitle', { choice: choiceLabel(c, this.agents, this.models) })
  }

  // ------------------------------------------------------------------ popover

  private show(): void {
    const c = this.choice()
    if (!c || this.disabled) return
    this.isOpen = true
    this.view = c.agent
    this.query = ''
    this.search.value = ''
    this.editingCustom = false
    void this.loadModels(c.agent, false)
    // Fit above the input: never taller than the room between the panel top and the chat box.
    const box = (this.el.closest('.chat-box') as HTMLElement | null) ?? this.el
    const room = box.getBoundingClientRect().top - 12
    this.pop.style.setProperty('--ap-max', `${Math.max(200, Math.min(440, Math.floor(room)))}px`)
    this.pop.hidden = false
    this.renderPop()
    this.renderTrigger()
    document.addEventListener('mousedown', this.onDocDown, true)
    document.addEventListener('keydown', this.onDocKey, true)
    requestAnimationFrame(() => this.search.focus({ preventScroll: true }))
  }

  private close(refocus: boolean): void {
    if (!this.isOpen) return
    this.isOpen = false
    this.pop.hidden = true
    document.removeEventListener('mousedown', this.onDocDown, true)
    document.removeEventListener('keydown', this.onDocKey, true)
    this.renderTrigger()
    if (refocus) this.onPicked?.()
  }

  private onDocDown = (e: MouseEvent) => {
    if (!this.el.contains(e.target as Node)) this.close(false)
  }

  private onDocKey = (e: KeyboardEvent) => {
    if (this.isOpen && e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      this.close(true)
    }
  }

  private renderPop(): void {
    this.renderRail()
    this.renderList()
    this.renderFoot()
  }

  private renderRail(): void {
    replace(
      this.rail,
      this.agents
        .filter((a) => a.available)
        .map((a) =>
          h(
            'button',
            {
              class: `ap-rail-btn${a.id === this.view && !this.query ? ' on' : ''}`,
              role: 'tab',
              'aria-selected': a.id === this.view ? 'true' : 'false',
              title: `${a.label}${a.resumable ? '' : t('ag.noSession')}`,
              'aria-label': a.label,
              onMouseDown: (e: Event) => e.preventDefault(),
              onClick: () => this.setView(a.id)
            },
            agentGlyph(a.id, 18)
          )
        ),
      h(
        'button',
        {
          class: 'ap-rail-btn subtle',
          title: t('ag.redetectTitle'),
          'aria-label': t('ag.redetect'),
          onMouseDown: (e: Event) => e.preventDefault(),
          onClick: () => {
            void this.detect(true)
            if (this.view) void this.loadModels(this.view, true)
          }
        },
        icon('refresh', 13)
      )
    )
  }

  /** Shows another agent's models without closing (rail click, ← / →). */
  private setView(agent: AgentId): void {
    this.view = agent
    if (this.query) {
      this.query = ''
      this.search.value = ''
    }
    this.editingCustom = false
    void this.loadModels(agent, false)
    this.renderPop()
    this.search.focus({ preventScroll: true })
  }

  private onQuery(): void {
    this.query = this.search.value
    this.active = 0
    this.editingCustom = false
    // Searching covers every agent: fetch the lists not loaded yet.
    if (this.query.trim()) for (const a of this.agents) if (a.available) void this.loadModels(a.id, false)
    this.renderRail()
    this.renderList()
  }

  private isCurrent(row: PickerRow): boolean {
    const c = this.choice()
    return Boolean(c && c.agent === row.agent && (c.model ?? null) === (row.model?.id ?? null))
  }

  private renderList(): void {
    const searching = Boolean(this.query.trim())
    const view = this.info(this.view)
    const out: HTMLElement[] = []
    if (searching) {
      this.rows = searchRows(this.agents, this.models, this.query)
      const pending = this.agents.filter((a) => a.available && this.loading.has(a.id)).map((a) => a.label)
      if (this.rows.length === 0 && pending.length === 0) out.push(h('div', { class: 'ap-empty' }, t('ag.noMatch')))
      if (pending.length > 0) out.push(h('div', { class: 'ap-note' }, h('span', { class: 'spinner sm' }), t('ag.loadingFrom', { agents: pending.join(', ') })))
    } else if (view) {
      const models = this.models[view.id]
      const stored = this.prefs.model[view.id] ?? null
      this.rows = agentRows(view, models)
      // A custom id the user typed earlier stays pickable.
      if (stored && !models?.some((m) => m.id === stored)) {
        this.rows.push({ agent: view.id, agentLabel: view.label, model: { id: stored, label: stored, efforts: [...view.efforts] }, label: stored })
      }
      this.rows.push({ custom: true, agent: view.id })
      if (this.loading.has(view.id) && !models) out.push(h('div', { class: 'ap-note' }, h('span', { class: 'spinner sm' }), t('ag.fetching')))
      else if (this.modelErrors[view.id]) out.push(h('div', { class: 'ap-note warn', title: this.modelErrors[view.id] }, icon('warning', 11), t('ag.listFailed')))
    } else {
      this.rows = []
    }
    if (this.active >= this.rows.length) this.active = Math.max(0, this.rows.length - 1)
    if (!searching && this.active === 0) {
      const at = this.rows.findIndex((r) => !isCustom(r) && this.isCurrent(r))
      if (at >= 0) this.active = at
    }
    const rowsEl = this.rows.map((row, i) => this.rowEl(row, i, searching))
    replace(this.list, ...out, ...rowsEl)
    this.paintActive(false)
  }

  private rowEl(row: Row, i: number, searching: boolean): HTMLElement {
    if (isCustom(row)) {
      if (this.editingCustom) {
        const input = h('input', {
          class: 'ap-custom-input',
          type: 'text',
          placeholder: t('ag.customPlaceholder'),
          spellcheck: 'false',
          onKeyDown: (e: KeyboardEvent) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              const value = (e.target as HTMLInputElement).value.trim()
              if (!value) return
              if (!isModelText(value)) return void (e.target as HTMLInputElement).classList.add('bad')
              this.pick({ agent: row.agent, agentLabel: this.agentLabel(row.agent), model: { id: value, label: value, efforts: [] }, label: value })
            } else if (e.key === 'ArrowUp') {
              e.preventDefault()
              this.editingCustom = false
              this.renderList()
              this.search.focus({ preventScroll: true })
            }
          }
        }) as HTMLInputElement
        requestAnimationFrame(() => input.focus({ preventScroll: true }))
        return h('div', { class: 'ap-row custom editing', 'data-i': String(i) }, icon('sliders', 13, 'ap-row-ico'), input)
      }
      return h(
        'div',
        {
          class: 'ap-row custom',
          role: 'option',
          id: `ap-row-${i}`,
          'data-i': String(i),
          onMouseDown: (e: Event) => e.preventDefault(),
          onMouseMove: () => this.hover(i),
          onClick: () => this.choose(i)
        },
        icon('sliders', 13, 'ap-row-ico'),
        h('span', { class: 'ap-row-label' }, t('ag.custom'))
      )
    }
    const current = this.isCurrent(row)
    return h(
      'div',
      {
        class: `ap-row${current ? ' current' : ''}${row.model ? '' : ' default'}`,
        role: 'option',
        id: `ap-row-${i}`,
        'aria-selected': current ? 'true' : 'false',
        'data-i': String(i),
        title: row.model ? `${row.agentLabel} · ${row.model.id}` : t('ag.defaultModel', { agent: row.agentLabel }),
        onMouseDown: (e: Event) => e.preventDefault(),
        onMouseMove: () => this.hover(i),
        onClick: () => this.choose(i)
      },
      searching ? agentGlyph(row.agent, 14) : null,
      h('span', { class: 'ap-row-label ellipsis' }, row.label),
      searching ? h('span', { class: 'ap-row-agent' }, row.agentLabel) : row.model?.hint ? h('span', { class: 'ap-row-agent' }, row.model.hint) : null,
      h('span', { class: 'ap-row-check' }, current ? icon('check', 14) : null)
    )
  }

  private hover(i: number): void {
    if (this.active === i) return
    this.active = i
    this.paintActive(false)
  }

  private paintActive(scroll: boolean): void {
    const els = this.list.querySelectorAll<HTMLElement>('.ap-row')
    els.forEach((el) => el.classList.toggle('active', Number(el.dataset.i) === this.active))
    const target = this.list.querySelector<HTMLElement>(`.ap-row[data-i="${this.active}"]`)
    if (target?.id) this.search.setAttribute('aria-activedescendant', target.id)
    else this.search.removeAttribute('aria-activedescendant')
    if (scroll && target) scrollWithin(this.list, target)
  }

  private choose(i: number): void {
    const row = this.rows[i]
    if (!row) return
    if (isCustom(row)) {
      this.editingCustom = true
      this.active = i
      this.renderList()
      return
    }
    this.pick(row)
  }

  /** Applies an agent + model (keeping that agent's effort when the model has it) and closes. */
  private pick(row: PickerRow): void {
    this.commit((p) => {
      p.agent = row.agent
      p.model[row.agent] = row.model?.id ?? null
    })
    void this.loadModels(row.agent, false)
    this.close(true)
  }

  private onSearchKey(e: KeyboardEvent): void {
    const n = this.rows.length
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      if (n === 0) return
      this.active = (this.active + (e.key === 'ArrowDown' ? 1 : n - 1)) % n
      this.paintActive(true)
      return
    }
    if (e.key === 'Enter') {
      e.preventDefault()
      this.choose(this.active)
      return
    }
    // With an empty search, ← / → walk the agent rail.
    if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && !this.query && this.view) {
      e.preventDefault()
      this.setView(railStep(this.agents, this.view, e.key === 'ArrowRight' ? 1 : -1))
    }
  }

  // ------------------------------------------------------------------ effort slider

  /** The effort levels for the agent in view and the model picked for it. */
  private effortTarget(): { agent: AgentInfo; levels: string[]; effort: string | null; fallback: string | null } | null {
    const agent = this.info(this.view)
    if (!agent) return null
    const modelId = this.prefs.model[agent.id] ?? null
    const listed = modelId ? (this.models[agent.id]?.find((m) => m.id === modelId) ?? null) : null
    const levels = effortOptions(agent, listed)
    const stored = this.prefs.effort[agent.id] ?? null
    return { agent, levels, effort: stored && levels.includes(stored) ? stored : null, fallback: listed?.defaultEffort ?? null }
  }

  private renderFoot(): void {
    const target = this.effortTarget()
    if (!target || target.levels.length === 0) {
      this.foot.classList.add('off')
      replace(
        this.foot,
        h('span', { class: 'ap-eff-label' }, 'Effort'),
        h('span', { class: 'ap-eff-none' }, target ? this.noEffortText(target.agent) : '')
      )
      return
    }
    this.foot.classList.remove('off')
    const { levels } = target
    const n = levels.length
    const label = h(
      'button',
      {
        class: `ap-eff-label${target.effort ? '' : ' auto'}`,
        title: target.effort ? t('ag.effortReset') : t('ag.effortAuto'),
        onMouseDown: (e: Event) => e.preventDefault(),
        onClick: () => this.setEffort(target.agent.id, null)
      },
      target.effort ? shortEffort(target.effort) : 'Auto'
    )
    const fill = h('span', { class: 'ap-fill' })
    const thumb = h('span', { class: 'ap-thumb' })
    const dots = levels.map((level, i) =>
      h('span', { class: 'ap-dot', style: `left:${n === 1 ? 50 : (i / (n - 1)) * 100}%`, title: effortLabel(level) })
    )
    // The pill holds the fill; dots and thumb sit on a rail inset by the thumb's radius.
    const inner = h('span', { class: 'ap-inner' }, ...dots, thumb)
    const track = h('span', { class: 'ap-track' }, fill, inner)
    const slider = h(
      'div',
      {
        class: `ap-slider${target.effort ? '' : ' auto'}`,
        role: 'slider',
        tabindex: '0',
        'aria-label': t('ag.effortOf', { agent: target.agent.label }),
        'aria-valuemin': '0',
        'aria-valuemax': String(n - 1)
      },
      track
    ) as HTMLElement
    const paint = (i: number, auto: boolean) => {
      const pct = n === 1 ? 50 : (i / (n - 1)) * 100
      fill.style.width = `calc(10px + (100% - 20px) * ${pct / 100})`
      thumb.style.left = `${pct}%`
      slider.classList.toggle('auto', auto)
      slider.setAttribute('aria-valuenow', String(i))
      slider.setAttribute('aria-valuetext', auto ? `Auto (${effortLabel(levels[i])})` : effortLabel(levels[i]))
      dots.forEach((d, k) => d.classList.toggle('passed', k <= i && !auto))
    }
    paint(effortIndex(levels, target.effort, target.fallback), !target.effort)

    let dragging = -1
    const at = (clientX: number) => {
      const r = inner.getBoundingClientRect()
      return stepAt(r.width > 0 ? (clientX - r.left) / r.width : 0, n)
    }
    slider.addEventListener('pointerdown', (e: PointerEvent) => {
      if (e.button !== 0) return
      e.preventDefault()
      slider.focus({ preventScroll: true })
      slider.setPointerCapture?.(e.pointerId)
      dragging = at(e.clientX)
      paint(dragging, false)
    })
    slider.addEventListener('pointermove', (e: PointerEvent) => {
      if (dragging < 0) return
      const i = at(e.clientX)
      if (i !== dragging) {
        dragging = i
        paint(i, false)
      }
    })
    const end = () => {
      if (dragging < 0) return
      const i = dragging
      dragging = -1
      this.setEffort(target.agent.id, levels[i], false)
      label.textContent = shortEffort(levels[i])
      label.classList.remove('auto')
    }
    slider.addEventListener('pointerup', end)
    slider.addEventListener('pointercancel', end)
    slider.addEventListener('keydown', (e: KeyboardEvent) => {
      const current = effortIndex(levels, this.effortTarget()?.effort ?? null, target.fallback)
      const next = stepForKey(e.key, current, n)
      if (next === null) return
      e.preventDefault()
      e.stopPropagation()
      paint(next, false)
      this.setEffort(target.agent.id, levels[next], false)
      label.textContent = shortEffort(levels[next])
      label.classList.remove('auto')
    })
    replace(this.foot, label, slider)
  }

  private noEffortText(agent: AgentInfo): string {
    const withLevels = (this.models[agent.id] ?? []).some((m) => m.efforts.length > 0)
    if (!this.prefs.model[agent.id] && withLevels) return t('ag.effortInModel', { agent: agent.label })
    return t('ag.noEffort')
  }

  private setEffort(agent: AgentId, effort: string | null, rerender = true): void {
    this.commit((p) => {
      p.effort[agent] = effort
    })
    if (rerender && this.isOpen) this.renderFoot()
  }
}
