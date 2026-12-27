// Pictures in PR bodies, comments and chat, and in image diffs. Frames have no network, so the
// worker fetches each one (`media.fetchImage`, `pr.imageDiff`) and answers a `data:` URL that
// only ever goes into an `<img src>` (an SVG stays an image: no scripts, never inline markup).
// Markdown placeholders load when they scroll near the viewport, three at a time; a click opens
// the lightbox on every picture of the view, to step through with ‹ / › or ← / → (Esc or a click
// outside closes it).
import type { ImagePayload } from '../protocol.ts'
import { dateLocale, t } from '../shared/i18n.ts'
import { openExternal, request } from './bridge.ts'
import { h, icon, replace } from './dom.ts'
import { applyAction, clampIndex, counterText, galleryKeyAction, neighbours } from './gallery.ts'

const CONCURRENCY = 3
const RETRY_AFTER_MS = 30_000

// ------------------------------------------------------------------------------- loading queue

let active = 0
const waiting: (() => void)[] = []

function enqueue<T>(job: () => Promise<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const run = () => {
      active++
      job()
        .then(resolve, reject)
        .finally(() => {
          active--
          waiting.shift()?.()
        })
    }
    if (active < CONCURRENCY) run()
    else waiting.push(run)
  })
}

const pending = new Map<string, Promise<ImagePayload>>()
/** Finished answers, so a re-rendered comment shows its picture at once. */
const settled = new Map<string, ImagePayload | Error>()

/** One image through the worker, shared by every placeholder that shows it. */
export function loadImage(key: string, fetcher: () => Promise<ImagePayload>): Promise<ImagePayload> {
  let hit = pending.get(key)
  if (!hit) {
    hit = enqueue(fetcher)
    pending.set(key, hit)
    hit.then(
      (payload) => settled.set(key, payload),
      (error: unknown) => {
        settled.set(key, error instanceof Error ? error : new Error(String(error)))
        // A failure may be passing (network, rate limit): try again later.
        setTimeout(() => {
          pending.delete(key)
          settled.delete(key)
        }, RETRY_AFTER_MS)
      }
    )
  }
  return hit
}

const fetchUrl = (url: string) => loadImage(url, () => request('media.fetchImage', { url }, { timeoutMs: 45_000 }))

export function formatBytes(n: number | null | undefined): string {
  if (!n || n < 0) return ''
  const fmt = (v: number, digits: number) => v.toLocaleString(dateLocale(), { maximumFractionDigits: digits })
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${fmt(n / 1024, 0)} KB`
  return `${fmt(n / (1024 * 1024), 1)} MB`
}

function tooLargeText(size: number | null): string {
  return size ? t('img.tooLarge', { size: formatBytes(size) }) : t('img.tooLargeUnknown')
}

// ------------------------------------------------------------------------------- markdown images

function openButton(url: string): HTMLElement {
  return h(
    'button',
    {
      class: 'md-img-open',
      onClick: (e: Event) => {
        e.preventDefault()
        e.stopPropagation()
        void openExternal(url)
      }
    },
    icon('external', 11),
    t('img.openInBrowser')
  )
}

function paint(el: HTMLElement, url: string, result: ImagePayload | Error): void {
  el.dataset.imgState = 'done'
  const alt = el.dataset.imgAlt ?? ''
  const label = alt || t('md.image')
  if (result instanceof Error || (!result.tooLarge && !result.dataUrl)) {
    el.classList.add('failed')
    el.replaceChildren(
      h(
        'span',
        { class: 'md-img-ph', title: result instanceof Error ? result.message : '' },
        icon('image', 13),
        h('span', { class: 'md-img-alt' }, label),
        h('span', { class: 'md-img-note' }, t('img.loadFailed')),
        openButton(url)
      )
    )
    return
  }
  if (result.tooLarge || !result.dataUrl) {
    el.classList.add('big')
    el.replaceChildren(
      h(
        'span',
        { class: 'md-img-ph' },
        icon('image', 13),
        h('span', { class: 'md-img-alt' }, label),
        h('span', { class: 'md-img-note' }, tooLargeText(result.sizeBytes)),
        openButton(url)
      )
    )
    return
  }
  const src = result.dataUrl
  const img = h('img', { class: 'md-img-el', src, alt, decoding: 'async', draggable: 'false' }) as HTMLImageElement
  const width = Number(el.dataset.imgW)
  if (width > 0) img.style.width = `${width}px`
  img.addEventListener('click', (e) => {
    // Inside a link the picture still opens large; the lightbox offers the original.
    e.preventDefault()
    e.stopPropagation()
    openGalleryAt(el, { key: url, alt, url, src, ...(alt ? { caption: alt } : {}) })
  })
  el.classList.add('ready')
  el.replaceChildren(img)
}

async function hydrate(el: HTMLElement): Promise<void> {
  const url = el.dataset.imgSrc ?? ''
  if (!url) return
  el.classList.add('loading')
  try {
    paint(el, url, await fetchUrl(url))
  } catch (error) {
    paint(el, url, error instanceof Error ? error : new Error(String(error)))
  } finally {
    el.classList.remove('loading')
  }
}

/** Starts loading markdown images under `root` as they come near the viewport. */
export function watchImages(root: HTMLElement): void {
  const seen = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue
        seen.unobserve(entry.target)
        void hydrate(entry.target as HTMLElement)
      }
    },
    { rootMargin: '400px 0px' }
  )
  const scan = (node: Element) => {
    const found: HTMLElement[] = []
    if (node.matches('.md-img-live')) found.push(node as HTMLElement)
    node.querySelectorAll<HTMLElement>('.md-img-live').forEach((el) => found.push(el))
    for (const el of found) {
      if (el.dataset.imgState) continue
      el.dataset.imgState = 'pending'
      const done = settled.get(el.dataset.imgSrc ?? '')
      if (done) paint(el, el.dataset.imgSrc ?? '', done)
      else seen.observe(el)
    }
  }
  scan(root)
  new MutationObserver((records) => {
    for (const record of records) {
      record.addedNodes.forEach((node) => {
        if (node.nodeType === Node.ELEMENT_NODE) scan(node as Element)
      })
    }
  }).observe(root, { childList: true, subtree: true })
}

// ------------------------------------------------------------------------------- lightbox

/** One picture of the lightbox: its data URL when it already loaded, else how to load it. */
export interface GalleryItem {
  /** The frame cache key (the image URL, or commit + side + path for an image diff). */
  key: string
  alt: string
  caption?: string
  /** The original, for "Open in browser". */
  url?: string | null
  /** Instead of a URL: e.g. open the file on GitHub (image diffs). */
  onOpen?: () => void
  src?: string
  load?: () => Promise<ImagePayload>
}

/** Image diff panes, by element, so a gallery can be read back from the page. */
const paneItems = new WeakMap<Element, GalleryItem>()
/** Where a gallery is gathered from: the PR view's main area (Overview or Diff) or a chat. */
const GALLERY_ROOTS = '[data-gallery-root], .prv-main, .prv-chat, .chat'

/** Every picture in `root`, in the order they appear: markdown images (loaded or not; ones that
 *  failed are left out) and image diff panes. */
export function galleryItems(root: ParentNode): { el: Element; item: GalleryItem }[] {
  const out: { el: Element; item: GalleryItem }[] = []
  root.querySelectorAll('.md-img-live, [data-gallery-item]').forEach((el) => {
    const pane = paneItems.get(el)
    if (pane) {
      out.push({ el, item: pane })
      return
    }
    const node = el as HTMLElement
    const url = node.dataset.imgSrc ?? ''
    if (!url || node.classList.contains('failed')) return
    const alt = node.dataset.imgAlt ?? ''
    const shown = node.querySelector<HTMLImageElement>('img.md-img-el')?.src
    out.push({ el, item: { key: url, alt, url, ...(alt ? { caption: alt } : {}), ...(shown ? { src: shown } : {}), load: () => fetchUrl(url) } })
  })
  return out
}

/** Opens the lightbox on `el`'s picture, with every picture of its view to step through. */
export function openGalleryAt(el: Element, fallback: GalleryItem): void {
  const root = el.closest(GALLERY_ROOTS) ?? document.body
  const found = galleryItems(root)
  const index = found.findIndex((f) => f.el === el)
  if (index < 0) openGallery([fallback], 0)
  else openGallery(found.map((f) => f.item), index)
}

let current: { el: HTMLElement; cleanup: () => void } | null = null

export function closeLightbox(): void {
  if (!current) return
  const { el, cleanup } = current
  current = null
  el.remove()
  cleanup()
}

export function lightboxOpen(): boolean {
  return current !== null
}

/** One picture large over everything (a chat attachment). */
export function openLightbox(opts: { src: string; alt: string; url?: string | null; caption?: string; onOpen?: () => void }): void {
  openGallery([{ key: opts.src, alt: opts.alt, src: opts.src, url: opts.url, caption: opts.caption, onOpen: opts.onOpen }], 0)
}

/** What a gallery item is now: its data URL, a message, or still loading. */
function itemState(item: GalleryItem): ImagePayload | Error | 'loading' {
  if (item.src) return { dataUrl: item.src, sizeBytes: null }
  const done = settled.get(item.key)
  if (done) return done
  return item.load ? 'loading' : new Error('no image')
}

/** The pictures large over everything, Linear-style: `‹` / `›` and ← / → step through them
 *  (wrapping), a `2 / 5` counter, the caption, Open in browser and a strip of thumbnails. Esc,
 *  the close button or a click outside closes it; no key reaches the view underneath. */
export function openGallery(items: GalleryItem[], start: number): void {
  closeLightbox()
  if (items.length === 0) return
  const previous = document.activeElement as HTMLElement | null
  const many = items.length > 1
  let index = clampIndex(start, items.length)

  const title = h('span', { class: 'lb-title ellipsis' })
  const counter = h('span', { class: 'lb-count', 'aria-live': 'polite' })
  const meta = h('span', { class: 'lb-meta' })
  const openSlot = h('span', { class: 'lb-open' })
  const close = h(
    'button',
    { class: 'icon-btn lb-close', title: t('img.closeEsc'), 'aria-label': t('common.close'), onClick: () => closeLightbox() },
    icon('x', 16)
  )
  const view = h('div', { class: 'lb-view' })
  const nav = (dir: 'prev' | 'next') =>
    h(
      'button',
      {
        class: `lb-nav ${dir}`,
        title: dir === 'prev' ? t('img.prev') : t('img.next'),
        'aria-label': dir === 'prev' ? t('img.prev') : t('img.next'),
        onClick: (e: Event) => {
          e.stopPropagation()
          go(applyAction(dir, index, items.length))
        }
      },
      icon(dir === 'prev' ? 'chevron-left' : 'chevron-right', 22)
    )
  const stage = h('div', { class: 'lb-stage' }, many ? nav('prev') : null, view, many ? nav('next') : null)
  const thumbs = many ? h('div', { class: 'lb-thumbs', role: 'tablist', 'aria-label': t('img.thumbs') }) : null
  const thumbEls: HTMLButtonElement[] = []

  const thumbBody = (item: GalleryItem): HTMLElement => {
    const state = itemState(item)
    if (state === 'loading') return h('span', { class: 'lb-thumb-ph' }, icon('image', 14))
    if (state instanceof Error || !state.dataUrl) return h('span', { class: 'lb-thumb-ph' }, icon('image', 14))
    return h('img', { src: state.dataUrl, alt: '', draggable: 'false' })
  }
  if (thumbs) {
    items.forEach((item, i) => {
      const b = h(
        'button',
        {
          class: 'lb-thumb',
          role: 'tab',
          title: item.caption || item.alt || t('img.goTo', { n: i + 1 }),
          'aria-label': t('img.goTo', { n: i + 1 }),
          onClick: (e: Event) => {
            e.stopPropagation()
            go(i)
          }
        },
        thumbBody(item)
      ) as HTMLButtonElement
      thumbEls.push(b)
      thumbs.appendChild(b)
    })
  }

  /** Starts loading a picture not loaded yet; the thumbnail (and the view, when it is the one
   *  shown) fills in when it arrives. */
  const ensure = (i: number) => {
    const item = items[i]
    if (itemState(item) !== 'loading' || !item.load) return
    const done = () => {
      if (current?.el !== box) return
      thumbEls[i]?.replaceChildren(thumbBody(item))
      if (i === index) render()
    }
    loadImage(item.key, item.load).then(done, done)
  }

  const render = () => {
    const item = items[index]
    const label = item.caption || item.alt || t('md.image')
    title.textContent = label
    title.title = label
    box.setAttribute('aria-label', many ? `${label} (${counterText(index, items.length)})` : label)
    counter.textContent = counterText(index, items.length)
    meta.textContent = ''
    replace(
      openSlot,
      item.url || item.onOpen
        ? h(
            'button',
            {
              class: 'btn btn-sm',
              onClick: () => {
                if (item.onOpen) item.onOpen()
                else if (item.url) void openExternal(item.url)
              }
            },
            icon('external', 13),
            item.url ? t('img.openInBrowser') : t('common.openOnGitHub')
          )
        : null
    )
    const state = itemState(item)
    if (state === 'loading') {
      view.replaceChildren(h('div', { class: 'lb-msg' }, h('span', { class: 'spinner sm' }), t('img.loading')))
      ensure(index)
    } else if (state instanceof Error || (!state.tooLarge && !state.dataUrl)) {
      view.replaceChildren(h('div', { class: 'lb-msg' }, icon('image', 16), t('img.loadFailed')))
    } else if (state.tooLarge || !state.dataUrl) {
      meta.textContent = formatBytes(state.sizeBytes)
      view.replaceChildren(h('div', { class: 'lb-msg' }, icon('image', 16), tooLargeText(state.sizeBytes)))
    } else {
      const img = h('img', { class: 'lb-img', src: state.dataUrl, alt: item.alt }) as HTMLImageElement
      img.addEventListener('load', () => {
        if (img.naturalWidth) meta.textContent = [`${img.naturalWidth} × ${img.naturalHeight}`, formatBytes(state.sizeBytes)].filter(Boolean).join(' · ')
      })
      view.replaceChildren(img)
    }
    thumbEls.forEach((b, i) => {
      b.classList.toggle('on', i === index)
      b.setAttribute('aria-selected', i === index ? 'true' : 'false')
    })
    const on = thumbEls[index]
    if (on && thumbs) {
      // Only the strip scrolls (never scrollIntoView, which could move the page underneath).
      const left = on.offsetLeft - (thumbs.clientWidth - on.offsetWidth) / 2
      thumbs.scrollTo({ left: Math.max(0, left) })
    }
    // The neighbours load quietly, so ← / → rarely wait.
    for (const n of neighbours(index, items.length)) ensure(n)
  }

  const go = (i: number) => {
    const next = clampIndex(i, items.length)
    if (next === index) return
    index = next
    render()
  }

  const box = h(
    'div',
    { class: `lightbox${many ? ' gallery' : ''}`, role: 'dialog', 'aria-modal': 'true' },
    h('div', { class: 'lb-bar' }, counter, title, meta, h('span', { class: 'grow' }), openSlot, close),
    stage,
    thumbs
  )
  box.addEventListener('click', (e) => {
    if (e.target === box || e.target === stage || e.target === view) closeLightbox()
  })
  const onKey = (e: KeyboardEvent) => {
    const action = galleryKeyAction(e, items.length)
    if (!action) return
    // Capture phase: the view under the lightbox never sees these keys (no scrolling either).
    e.preventDefault()
    e.stopPropagation()
    if (action === 'close') closeLightbox()
    else go(applyAction(action, index, items.length))
  }
  document.addEventListener('keydown', onKey, true)
  current = {
    el: box,
    cleanup: () => {
      document.removeEventListener('keydown', onKey, true)
      if (previous && previous.isConnected) previous.focus()
    }
  }
  document.body.appendChild(box)
  render()
  close.focus()
}

// ------------------------------------------------------------------------------- image diffs

export type ImageSide = 'before' | 'after'

export interface ImagePane {
  side: ImageSide
  label: string
  tone: 'del' | 'add' | 'plain'
  /** A stable key for the frame cache (commit + side + path). */
  key: string
  load: () => Promise<ImagePayload>
}

/** Before / After (or only New / Deleted) of a changed image, on a checkerboard. */
export function imageCompare(panes: ImagePane[], opts: { path: string; openOnGitHub: () => void }): HTMLElement {
  const box = h('div', { class: `imgd${panes.length === 1 ? ' single' : ''}` })
  for (const pane of panes) {
    const meta = h('span', { class: 'imgd-meta' })
    const stage = h('div', { class: 'imgd-stage' }, h('div', { class: 'imgd-loading' }, h('span', { class: 'spinner sm' }), t('img.loading')))
    const paneEl = h(
      'div',
      { class: `imgd-pane ${pane.tone}`, 'data-gallery-item': '' },
      h('div', { class: 'imgd-head' }, h('span', { class: 'imgd-label' }, pane.label), meta),
      stage
    )
    const item: GalleryItem = { key: pane.key, alt: opts.path, caption: `${pane.label} · ${opts.path}`, onOpen: opts.openOnGitHub, load: pane.load }
    paneItems.set(paneEl, item)
    box.appendChild(paneEl)
    const show = (result: ImagePayload | Error) => {
      if (result instanceof Error || (!result.tooLarge && !result.dataUrl)) {
        stage.replaceChildren(
          h('div', { class: 'imgd-msg', title: result instanceof Error ? result.message : '' }, icon('image', 16), t('img.loadFailed'))
        )
        return
      }
      if (result.tooLarge || !result.dataUrl) {
        meta.textContent = formatBytes(result.sizeBytes)
        stage.replaceChildren(
          h(
            'div',
            { class: 'imgd-msg' },
            icon('image', 16),
            tooLargeText(result.sizeBytes),
            h('button', { class: 'btn btn-xs', onClick: () => opts.openOnGitHub() }, icon('external', 11), t('common.openOnGitHub'))
          )
        )
        return
      }
      const src = result.dataUrl
      const img = h('img', { class: 'imgd-img', src, alt: `${pane.label}: ${opts.path}`, draggable: 'false' }) as HTMLImageElement
      img.addEventListener('load', () => {
        const dims = img.naturalWidth ? `${img.naturalWidth} × ${img.naturalHeight}` : ''
        meta.textContent = [dims, formatBytes(result.sizeBytes)].filter(Boolean).join(' · ')
      })
      img.addEventListener('click', () => openGalleryAt(paneEl, { ...item, src }))
      stage.replaceChildren(img)
    }
    const done = settled.get(pane.key)
    if (done) show(done)
    else loadImage(pane.key, pane.load).then(show, (error: unknown) => show(error instanceof Error ? error : new Error(String(error))))
  }
  return box
}
