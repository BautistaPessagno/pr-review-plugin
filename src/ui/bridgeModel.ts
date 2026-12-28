// bridge.ts's pure parts (no DOM, unit-tested): the theme preference and toast de-duplication.

// Theme preference for the panel and the editor. `auto` follows Orca's light/dark; `light` and
// `dark` force a scheme in this plugin only. Pure (tests): the DOM side lives in bridge.ts.
import { t } from '../shared/i18n.ts'

export type Scheme = 'light' | 'dark'
export type ThemePref = 'auto' | Scheme

/** Shared by the panel and the editor through `orca.storage` (`onDidChange` keeps both in step). */
export const THEME_KEY = 'prefs:theme'

/** The toggle's cycle: Auto → Light → Dark → Auto. */
export const THEME_CYCLE: readonly ThemePref[] = ['auto', 'light', 'dark']

export function sanitizeThemePref(value: unknown): ThemePref {
  return value === 'light' || value === 'dark' ? value : 'auto'
}

export function nextThemePref(pref: ThemePref): ThemePref {
  const i = THEME_CYCLE.indexOf(pref)
  return THEME_CYCLE[(i + 1) % THEME_CYCLE.length]
}

/** The scheme the plugin shows. */
export function resolveScheme(pref: ThemePref, orca: Scheme): Scheme {
  return pref === 'auto' ? orca : pref
}

/** True when the plugin shows the other scheme than Orca: the `--orca-*` variables then carry the
 *  wrong palette, so the stylesheet swaps in its own complete one (`[data-forced]`). */
export function isForced(pref: ThemePref, orca: Scheme): boolean {
  return resolveScheme(pref, orca) !== orca
}

export function themeName(pref: ThemePref): string {
  return t(pref === 'auto' ? 'theme.auto' : pref === 'light' ? 'theme.light' : 'theme.dark')
}

/** Tooltip for the toggle: what it shows now and what the next click picks. */
export function themeTitle(pref: ThemePref, orca: Scheme): string {
  const now = pref === 'auto' ? t('theme.autoNow', { scheme: t(orca === 'dark' ? 'theme.schemeDark' : 'theme.schemeLight') }) : themeName(pref)
  return t('theme.title', { now, next: themeName(nextThemePref(pref)) })
}

/** Icon for the toggle: a half-filled circle for Auto, sun for Light, moon for Dark. */
export function themeIcon(pref: ThemePref): 'theme-auto' | 'sun' | 'moon' {
  return pref === 'auto' ? 'theme-auto' : pref === 'light' ? 'sun' : 'moon'
}

// The same toast fired again while it is still up (a retried send that fails the same way, four
// times) refreshes that one toast with a ×N count instead of stacking copies over the composer.
// No DOM here (unit-tested); bridge.ts draws the toasts.

export interface LiveToast {
  readonly isConnected: boolean
}

export function toastKey(message: string, tone: string): string {
  return `${tone}\u0000${message}`
}

/** `×3` for the third time in a row; nothing for the first. */
export function repeatLabel(count: number): string {
  return count > 1 ? `×${count}` : ''
}

export class ToastDedupe<T extends LiveToast> {
  private readonly live = new Map<string, { toast: T; count: number }>()

  /** The toast with this key still on screen, its count raised; null when there is none. */
  repeat(key: string): { toast: T; count: number } | null {
    const entry = this.live.get(key)
    if (!entry) return null
    if (!entry.toast.isConnected) {
      this.live.delete(key)
      return null
    }
    entry.count++
    return entry
  }

  add(key: string, toast: T): void {
    this.live.set(key, { toast, count: 1 })
  }

  /** Forgets a toast that went away (only if it is still the one under that key). */
  remove(key: string, toast: T): void {
    if (this.live.get(key)?.toast === toast) this.live.delete(key)
  }

  get size(): number {
    return this.live.size
  }
}
