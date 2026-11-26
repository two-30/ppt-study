import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { CSSProperties, PointerEvent, RefObject } from 'react'
import { flushSync } from 'react-dom'
import type { Deck } from './deck'
import { renderMarkdown } from './study-content'
import type { Note } from './study-content'
import { measurePaperNotes, mountPaperSlide, paper, splitRange, waitForPaperAssets } from './study-paper'
import type { PaperSettings } from './study-paper'
import './export-dialog.css'

const defaults: PaperSettings = { share: 50, slideAlign: 'start', fontSize: 11, lineHeight: 1.45, overflow: 'fit' }
const columnSpace = paper.width - paper.margin * 2 - paper.gap

const ExportPaper = memo(function ExportPaper({ paperRef, deck, page, note, settings }: {
  paperRef: RefObject<HTMLDivElement | null>
  deck: Deck
  page: number
  note?: Note
  settings: PaperSettings
}) {
  const html = useMemo(() => note ? renderMarkdown(note.body, page) : '', [note, page])
  const size = deck.format === 'pdf' ? deck.pages[page - 1] : deck.model
  const slideScale = Math.min(columnSpace * settings.share / 100 / size.width, (paper.height - paper.margin * 2) / size.height)
  const style = {
    width: paper.width,
    height: paper.height,
    '--paper-margin': `${paper.margin}px`,
    '--paper-gap': `${paper.gap}px`,
    '--paper-left': `${columnSpace * settings.share / 100}px`,
    '--paper-font': `${settings.fontSize}pt`,
    '--paper-leading': settings.lineHeight,
    '--paper-slide-scale': slideScale,
  } as CSSProperties

  return <div className="study-paper" ref={paperRef} style={style} inert>
    <div className="study-paper-columns">
      <div className="study-paper-slide" style={{ width: size.width * slideScale, height: size.height * slideScale, alignSelf: settings.slideAlign }} />
      <div className="study-paper-notes">
        <div className="study-paper-note">
          <h3>{note?.title ?? '这一页还没有讲解'}</h3>
          {note ? <div className="study-paper-text" dangerouslySetInnerHTML={{ __html: html }} /> : null}
        </div>
        <span className="study-paper-clip">其余内容已截断</span>
      </div>
    </div>
    <span className="study-paper-page">{page} / {deck.pageCount}</span>
  </div>
})

export function ExportDialog({ deck, notes, initialPage, onClose }: {
  deck: Deck
  notes?: ReadonlyMap<number, Note>
  initialPage: number
  onClose: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const previewArea = useRef<HTMLDivElement>(null)
  const previewPaper = useRef<HTMLDivElement>(null)
  const capturePaper = useRef<HTMLDivElement>(null)
  const [page, setPage] = useState(initialPage)
  const [capturePage, setCapturePage] = useState<number | null>(null)
  const [settings, setSettings] = useState(defaults)
  const [scale, setScale] = useState(1)
  const [fitFont, setFitFont] = useState(defaults.fontSize)
  const [clipped, setClipped] = useState(false)
  const [previewError, setPreviewError] = useState('')
  const [progress, setProgress] = useState<number | null>(null)
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')
  const busy = progress !== null
  const note = notes?.get(page)

  useLayoutEffect(() => {
    dialog.current!.showModal()
    const area = previewArea.current!
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect
      if (width && height) setScale(Math.min(width / paper.width, height / paper.height, 1))
    })
    observer.observe(area)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    let active = true
    let slide: ReturnType<typeof mountPaperSlide> | undefined
    const element = previewPaper.current!
    async function showSlide() {
      try {
        slide = mountPaperSlide(element, deck, page)
        await slide.ready
      } catch (problem) {
        if (!active) return
        setPreviewError(`第 ${page} 页课件无法预览。`)
        console.warn('导出预览失败', problem)
      }
    }
    void showSlide()
    return () => {
      active = false
      slide?.dispose()
    }
  }, [deck, page])

  useLayoutEffect(() => {
    const element = previewPaper.current!
    let active = true
    function measure() {
      const fit = measurePaperNotes(element, settings.overflow)
      setFitFont(settings.fontSize * fit)
      setClipped(Boolean(element.querySelector('[data-clipped]')))
    }
    measure()
    void waitForPaperAssets(element).then(() => { if (active) measure() })
    return () => { active = false }
  }, [page, note, settings])

  function adjust<Key extends keyof PaperSettings>(key: Key, value: PaperSettings[Key]) {
    setSettings(previous => ({ ...previous, [key]: value }))
    setStatus('')
    setError('')
  }

  function selectPage(nextPage: number) {
    setPage(nextPage)
    setPreviewError('')
  }

  function adjustShare(share: number) {
    adjust('share', Math.max(splitRange.min, Math.min(splitRange.max, Math.round(share))))
  }

  function dragSplit(event: PointerEvent<HTMLDivElement>) {
    const bounds = event.currentTarget.parentElement!.getBoundingClientRect()
    const x = (event.clientX - bounds.left) * paper.width / bounds.width
    adjustShare((x - paper.margin - paper.gap / 2) / columnSpace * 100)
  }

  async function download() {
    setProgress(0)
    setStatus('')
    setError('')
    let exportingPage = 0
    try {
      const { exportStudyPdf } = await import('./export-pdf')
      await exportStudyPdf(deck.name, deck.pageCount, async nextPage => {
        flushSync(() => setCapturePage(nextPage))
        const element = capturePaper.current!
        const slide = mountPaperSlide(element, deck, nextPage)
        try {
          await slide.ready
          await waitForPaperAssets(element)
          measurePaperNotes(element, settings.overflow)
          return { element, dispose: slide.dispose }
        } catch (problem) {
          slide.dispose()
          throw problem
        }
      }, nextPage => {
        exportingPage = nextPage
        setProgress(nextPage)
      })
      setStatus(`已下载 ${deck.pageCount} 页 PDF`)
    } catch (problem) {
      setError(exportingPage ? `生成 PDF 失败，处理到第 ${exportingPage} 页。请重试。` : '无法生成 PDF，请重试。')
      console.warn('导出 PDF 失败', problem)
    } finally {
      setCapturePage(null)
      setProgress(null)
    }
  }

  const divider = paper.margin + paper.gap / 2 + columnSpace * settings.share / 100
  const previewStatus = previewError || (!note
    ? '本页没有对应的 AI 内容'
    : clipped ? '本页文字超出，超出部分将被截断'
      : fitFont < settings.fontSize ? `本页已缩小至 ${fitFont.toFixed(1)} pt` : '')

  return <dialog ref={dialog} className="export-dialog" aria-labelledby="export-title" onClose={onClose}
    onCancel={event => { if (busy) event.preventDefault() }}>
    <header className="export-header">
      <div><h2 id="export-title">导出 PDF</h2><p>{deck.name} · A4 横向 · {deck.pageCount} 页</p></div>
      <button type="button" className="icon-btn" aria-label="关闭导出" disabled={busy} onClick={onClose}>×</button>
    </header>
    <div className="export-body">
      <fieldset className="export-options" disabled={busy}>
        <label className="export-control">
          <span>课件宽度 <output>{settings.share}%</output></span>
          <input aria-label="课件宽度" type="range" min={splitRange.min} max={splitRange.max} value={settings.share} onChange={event => adjustShare(event.target.valueAsNumber)} />
        </label>
        <label className="export-control">
          <span>课件垂直对齐</span>
          <select value={settings.slideAlign} onChange={event => adjust('slideAlign', event.target.value as PaperSettings['slideAlign'])}>
            <option value="start">靠上</option>
            <option value="center">居中</option>
            <option value="end">靠下</option>
          </select>
        </label>
        <label className="export-control">
          <span>文字字号 <output>{settings.fontSize} pt</output></span>
          <input aria-label="文字字号" type="range" min="8" max="18" step="0.5" value={settings.fontSize} onChange={event => adjust('fontSize', event.target.valueAsNumber)} />
        </label>
        <label className="export-control">
          <span>行间距</span>
          <select value={settings.lineHeight} onChange={event => adjust('lineHeight', Number(event.target.value))}>
            <option value="1.2">紧凑 · 1.2</option>
            <option value="1.45">标准 · 1.45</option>
            <option value="1.7">宽松 · 1.7</option>
          </select>
        </label>
        <label className="export-control">
          <span>文字超出时</span>
          <select value={settings.overflow} onChange={event => adjust('overflow', event.target.value === 'clip' ? 'clip' : 'fit')}>
            <option value="fit">缩小字号，保留全文</option>
            <option value="clip">保留字号，截断超出部分</option>
          </select>
        </label>
      </fieldset>
      <section className="export-preview" aria-label="PDF 预览">
        <div className="export-preview-bar">
          <div className="export-page-nav">
            <button type="button" className="icon-btn" aria-label="预览上一页" disabled={busy || page === 1} onClick={() => selectPage(page - 1)}>‹</button>
            <select aria-label="预览页码" value={page} disabled={busy} onChange={event => selectPage(Number(event.target.value))}>
              {Array.from({ length: deck.pageCount }, (_, index) => <option key={index + 1} value={index + 1}>第 {index + 1} 页</option>)}
            </select>
            <button type="button" className="icon-btn" aria-label="预览下一页" disabled={busy || page === deck.pageCount} onClick={() => selectPage(page + 1)}>›</button>
          </div>
          <p className="export-preview-status" role="status">{previewStatus}</p>
        </div>
        <div className="export-preview-area" ref={previewArea}>
          <div className="export-preview-frame" style={{ width: paper.width * scale, height: paper.height * scale }}>
            <div className="export-preview-sheet" style={{ transform: `scale(${scale})` }}>
              <ExportPaper paperRef={previewPaper} deck={deck} page={page} note={note} settings={settings} />
            </div>
            {!busy ? <div className="export-divider" style={{ left: divider * scale, insetBlock: paper.margin * scale }}
              role="separator" aria-label="拖动调整课件宽度" aria-orientation="vertical" aria-valuemin={splitRange.min}
              aria-valuemax={splitRange.max} aria-valuenow={settings.share} aria-valuetext={`课件 ${settings.share}%`} tabIndex={0}
              onPointerDown={event => { if (event.button === 0) event.currentTarget.setPointerCapture(event.pointerId) }}
              onPointerMove={event => { if (event.currentTarget.hasPointerCapture(event.pointerId)) dragSplit(event) }}
              onKeyDown={event => {
                const shares: Record<string, number> = { ArrowLeft: settings.share - 1, ArrowRight: settings.share + 1, Home: splitRange.min, End: splitRange.max }
                if (!Object.hasOwn(shares, event.key)) return
                event.preventDefault()
                adjustShare(shares[event.key])
              }} /> : null}
          </div>
        </div>
      </section>
    </div>
    <footer className="export-footer">
      <p role={error ? 'alert' : 'status'} className={error ? 'export-error' : undefined}>{error || (busy ? (progress ? `正在生成第 ${progress} / ${deck.pageCount} 页…` : '正在准备 PDF…') : status)}</p>
      <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void download()}>下载 PDF</button>
    </footer>
    {capturePage !== null ? <div className="export-capture" aria-hidden="true">
      <ExportPaper paperRef={capturePaper} deck={deck} page={capturePage} note={notes?.get(capturePage)} settings={settings} />
    </div> : null}
  </dialog>
}
