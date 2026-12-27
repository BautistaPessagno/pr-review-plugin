// Scroll-spy for the Diff tab: the file tree on the left follows the file the reader is in.
//
// - The active file is the one heading the diff list: the last card whose top is at or above the
//   list's top edge (plus a small slack, so a card that just reached the top already counts). When
//   every card is still below that line, the first one.
// - At the very end of the list, short files near the bottom could never reach the top edge, so
//   there the last card still on screen wins.
//
// Pure numbers over `getBoundingClientRect()` boxes (collapsed cards are just short ones). The
// caller measures once per animation frame (`FrameThrottle`), reads everything first and only
// then writes classes and the tree's own `scrollTop`; it never calls `scrollIntoView`, which
// would also scroll the diff and the tab around the tree.

/** A card this many pixels below the list's top edge already counts as heading it. */
export const SPY_SLACK_PX = 24

/** Within this many pixels of the end counts as "scrolled to the bottom". */
export const SPY_BOTTOM_PX = 2

/** A card's box on screen (`getBoundingClientRect()`), in list order. */
export interface SpyBox {
  readonly top: number
  readonly bottom: number
}

/** The index in `items` of the file heading the viewport between `scrollerTop` and
 *  `scrollerBottom`, or -1 for an empty list. `atBottom`: the list is scrolled to its very end. */
export function pickActiveFile(items: readonly SpyBox[], scrollerTop: number, scrollerBottom: number, atBottom: boolean): number {
  if (items.length === 0) return -1
  if (atBottom) {
    for (let i = items.length - 1; i >= 0; i--) {
      const r = items[i]
      if (r.top < scrollerBottom && r.bottom > scrollerTop) return i
    }
  }
  const line = scrollerTop + SPY_SLACK_PX
  let active = 0
  for (let i = 0; i < items.length; i++) {
    if (items[i].top <= line) active = i
    else break
  }
  return active
}

/** Whether a scroll box sits at its very end (a list too short to scroll is not "at the bottom",
 *  so its first file stays active rather than the last). */
export function isAtBottom(box: { readonly scrollTop: number; readonly scrollHeight: number; readonly clientHeight: number }): boolean {
  if (box.scrollHeight - box.clientHeight <= SPY_BOTTOM_PX) return false
  return box.scrollHeight - box.scrollTop - box.clientHeight <= SPY_BOTTOM_PX
}

/** Runs `run` at most once per animation frame, however many times `schedule` is called. */
export class FrameThrottle {
  private frame: number | null = null
  private readonly run: () => void
  private readonly raf: (cb: () => void) => number
  private readonly caf: (id: number) => void

  constructor(run: () => void, raf: (cb: () => void) => number = (cb) => requestAnimationFrame(cb), caf: (id: number) => void = (id) => cancelAnimationFrame(id)) {
    this.run = run
    this.raf = raf
    this.caf = caf
  }

  /** Bound, so it can be passed straight to `addEventListener` and removed again. */
  readonly schedule = (): void => {
    if (this.frame !== null) return
    this.frame = this.raf(() => {
      this.frame = null
      this.run()
    })
  }

  /** Drops a frame that has not run yet (the view is going away). */
  cancel(): void {
    if (this.frame === null) return
    this.caf(this.frame)
    this.frame = null
  }
}

// ------------------------------------------------------------------ collapse anchor
// Where the Diff tab's file list scrolls when one file card collapses or expands (Reviewed, the
// chevron, a click on the path). Like GitHub and Linear, the card the reader acted on stays put:
//
// - Its top is in view (`cardTop >= scrollerTop`): it keeps the same place on screen, so nothing
//   above or below it seems to jump.
// - The reader is inside a long file and only its sticky header shows at the top
//   (`cardTop < scrollerTop`): the card's top goes to the top of the list, so after a collapse the
//   next file sits right under it, ready to review, instead of skipping files.
//
// Pure numbers over `getBoundingClientRect()` tops; it never calls `scrollIntoView`, which would
// also scroll the tab around the list.

/** Before the change: how far below the list's top edge the card's top should end up. */
export function anchorTarget(cardTop: number, scrollerTop: number): number {
  const offset = cardTop - scrollerTop
  return offset >= 0 ? offset : 0
}

/** After the change (new layout measured): the list's `scrollTop` that puts the card's top
 *  `target` pixels below the list's top edge. Never negative. */
export function anchoredScrollTop(scrollTop: number, cardTop: number, scrollerTop: number, target: number): number {
  return Math.max(0, scrollTop + (cardTop - scrollerTop) - target)
}
