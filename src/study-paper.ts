import type { Deck } from './deck'

export const paper = { width: 1122, height: 1122 * 210 / 297, margin: 42, gap: 38 }
export const splitRange = { min: 25, max: 75 }
export const imageScale = 2.5

export type PaperSettings = {
  share: number
  slideAlign: 'start' | 'center' | 'end'
  fontSize: number
  lineHeight: number
  overflow: 'fit' | 'clip'
}

export function measurePaperNotes(element: HTMLElement, mode: PaperSettings['overflow']) {
  const column = element.querySelector<HTMLElement>('.study-paper-notes')!
  const note = column.querySelector<HTMLElement>('.study-paper-note')!
  const setScale = (scale: number) => note.style.setProperty('--note-scale', String(scale))
  function fits(scale: number) {
    setScale(scale)
    return note.scrollHeight * scale <= column.clientHeight && note.scrollWidth * scale <= column.clientWidth + 1
  }

  delete column.dataset.clipped
  if (fits(1)) return 1
  if (mode === 'clip') {
    column.dataset.clipped = ''
    return 1
  }

  let low = 0
  let high = 1
  for (let i = 0; i < 12; i++) {
    const middle = (low + high) / 2
    if (fits(middle)) low = middle
    else high = middle
  }
  setScale(low)
  return low
}

export async function waitForPaperAssets(element: HTMLElement) {
  const images = Array.from(element.querySelectorAll<HTMLImageElement>('img[src]'), image => image.decode().catch(() => undefined))
  await Promise.all([document.fonts.ready, ...images])
}

export function mountPaperSlide(element: HTMLElement, deck: Deck, page: number) {
  const target = element.querySelector<HTMLElement>('.study-paper-slide')!
  if (deck.format === 'pptx') {
    const handle = deck.renderSlide(deck.model, deck.model.slides[page - 1], { externalMedia: 'block' })
    const native = document.createElement('div')
    native.className = 'study-paper-native'
    native.append(handle.element)
    target.append(native)
    return {
      ready: handle.ready,
      dispose() {
        handle.dispose()
        native.remove()
      },
    }
  }

  const item = deck.pages[page - 1]
  const maxWidth = (paper.width - paper.margin * 2 - paper.gap) * splitRange.max / 100
  const maxHeight = paper.height - paper.margin * 2
  const viewport = item.page.getViewport({ scale: imageScale * Math.min(maxWidth / item.width, maxHeight / item.height) })
  const canvas = document.createElement('canvas')
  canvas.width = Math.ceil(viewport.width)
  canvas.height = Math.ceil(viewport.height)
  const task = item.page.render({ canvas, viewport })
  target.append(canvas)
  return {
    ready: task.promise,
    dispose() {
      task.cancel()
      item.page.cleanup()
      canvas.remove()
      canvas.width = 0
      canvas.height = 0
    },
  }
}
