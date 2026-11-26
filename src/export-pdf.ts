import { domToJpeg } from 'modern-screenshot'
import { PDFDocument, PageSizes } from 'pdf-lib'
import { imageScale, paper } from './study-paper'

export async function exportStudyPdf(
  name: string,
  pageCount: number,
  preparePage: (page: number) => Promise<{ element: HTMLElement; dispose: () => void }>,
  onProgress: (page: number) => void,
) {
  const pdf = await PDFDocument.create()
  const [height, width] = PageSizes.A4
  pdf.setTitle(`${name} · 课件与讲解`)
  for (let page = 1; page <= pageCount; page++) {
    onProgress(page)
    const { element, dispose } = await preparePage(page)
    try {
      const jpeg = await domToJpeg(element, {
        width: paper.width,
        height: paper.height,
        scale: imageScale,
        quality: 0.96,
        backgroundColor: '#fff',
      })
      const image = await pdf.embedJpg(jpeg)
      pdf.addPage([width, height]).drawImage(image, { x: 0, y: 0, width, height })
    } finally {
      dispose()
    }
  }

  const bytes = await pdf.save({ useObjectStreams: false })
  const blob = new Blob([new Uint8Array(bytes)], { type: 'application/pdf' })
  const href = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = href
  link.download = `${name} - 课件与讲解.pdf`
  document.body.append(link)
  link.click()
  link.remove()
  window.setTimeout(() => URL.revokeObjectURL(href), 60_000)
}
