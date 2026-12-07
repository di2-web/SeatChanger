import jsPDF from 'jspdf'
import { type SeatLayout, DEFAULT_LAYOUTS } from '../types/layout'
import { type SeatEntry } from '../services/dataService'

export interface GeneratedSeatAssets {
  imageFile: File
  pdfFile: File
  pngDataUrl: string
  pdf: jsPDF
}

function fitText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  fontWeight: string,
  baseSize: number,
  minSize: number,
  fontFamily: string
): number {
  let size = baseSize
  while (size > minSize) {
    ctx.font = `${fontWeight} ${size}px ${fontFamily}`
    if (ctx.measureText(text).width <= maxWidth) {
      return size
    }
    size -= 1
  }
  ctx.font = `${fontWeight} ${minSize}px ${fontFamily}`
  return minSize
}

export function renderSeatMapToCanvas(
  seatMap: SeatEntry[],
  layout?: SeatLayout | null
): HTMLCanvasElement | null {
  if (!seatMap || seatMap.length === 0) return null

  const currentLayout = layout || DEFAULT_LAYOUTS[0]
  const cols = Math.max(1, currentLayout.columns || 7)
  const rows = Math.max(1, currentLayout.rows || 6)
  const totalCells = rows * cols

  let studentIdx = 0
  const gridCells: { isSeat: boolean; student: SeatEntry | null }[] = []

  for (let i = 0; i < totalCells; i++) {
    const isSeat = currentLayout.seats ? currentLayout.seats[i] : true
    if (isSeat) {
      if (studentIdx < seatMap.length) {
        gridCells.push({ isSeat: true, student: seatMap[studentIdx] })
      } else {
        gridCells.push({ isSeat: true, student: null })
      }
      studentIdx++
    } else {
      gridCells.push({ isSeat: false, student: null })
    }
  }

  // 先生視点（教卓が手前＝下部になるよう180度回転）
  const displayCells = [...gridCells].reverse()

  const scale = 2
  const logicalW = 1126
  const padX = 32
  const padY = 32
  const gap = 10
  const contentW = logicalW - padX * 2
  const cardW = (contentW - gap * (cols - 1)) / cols
  const cardH = Math.max(82, Math.min(104, Math.round(cardW * 0.62)))
  const gridH = rows * cardH + (rows - 1) * gap
  const deskMarginTop = 20
  const deskW = 160
  const deskH = 42
  const logicalH = padY + gridH + deskMarginTop + deskH + padY

  const canvas = document.createElement('canvas')
  canvas.width = logicalW * scale
  canvas.height = logicalH * scale

  const ctx = canvas.getContext('2d')
  if (!ctx) return null

  ctx.scale(scale, scale)

  const fontFamily = '"Hiragino Kaku Gothic ProN", "Yu Gothic", "Meiryo", system-ui, -apple-system, sans-serif'

  // Background
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, logicalW, logicalH)

  // Draw seats
  for (let idx = 0; idx < displayCells.length; idx++) {
    const cell = displayCells[idx]
    if (!cell.student || cell.student.number <= 0) continue

    const r = Math.floor(idx / cols)
    const c = idx % cols
    const x = padX + c * (cardW + gap)
    const y = padY + r * (cardH + gap)

    // Card background & border
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(x, y, cardW, cardH)
    ctx.strokeStyle = '#b5b5b5'
    ctx.lineWidth = 1
    ctx.strokeRect(x + 0.5, y + 0.5, cardW - 1, cardH - 1)

    const centerX = x + cardW / 2
    const dividerY = y + 29

    // Student number
    ctx.fillStyle = '#4b5563'
    ctx.font = `600 14px ${fontFamily}`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(String(cell.student.number), centerX, y + 16)

    // Divider line
    ctx.strokeStyle = '#cccccc'
    ctx.beginPath()
    ctx.moveTo(x + 10, dividerY)
    ctx.lineTo(x + cardW - 10, dividerY)
    ctx.stroke()

    const maxTextW = cardW - 14

    // Ruby text (above name)
    if (cell.student.ruby) {
      fitText(ctx, cell.student.ruby, maxTextW, '400', 10, 7, fontFamily)
      ctx.fillStyle = '#6b7280'
      ctx.fillText(cell.student.ruby, centerX, dividerY + 13)
    }

    // Student name
    const nameY = cell.student.ruby ? dividerY + 32 : dividerY + 25
    fitText(ctx, cell.student.name, maxTextW, '500', 16, 10, fontFamily)
    ctx.fillStyle = '#000000'
    ctx.fillText(cell.student.name, centerX, nameY)
  }

  // Teacher's desk (教卓) at bottom
  const deskX = (logicalW - deskW) / 2
  const deskY = padY + gridH + deskMarginTop
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(deskX, deskY, deskW, deskH)
  ctx.strokeStyle = '#b5b5b5'
  ctx.lineWidth = 1
  ctx.strokeRect(deskX + 0.5, deskY + 0.5, deskW - 1, deskH - 1)

  ctx.fillStyle = '#000000'
  ctx.font = `500 15px ${fontFamily}`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText('教卓', logicalW / 2, deskY + deskH / 2)

  return canvas
}

export function createPdfFromCanvas(
  canvas: HTMLCanvasElement,
  imgData?: string
): jsPDF {
  const resolvedImgData = imgData || canvas.toDataURL('image/png')

  const pdf = new jsPDF({
    orientation: 'landscape',
    unit: 'mm',
    format: 'a4',
  })

  const pdfWidth = pdf.internal.pageSize.getWidth()
  const pdfHeight = pdf.internal.pageSize.getHeight()

  const margin = 15
  const imgWidth = pdfWidth - margin * 2
  let imgHeight = (canvas.height * imgWidth) / canvas.width

  if (imgHeight > pdfHeight - margin * 2) {
    const scale = (pdfHeight - margin * 2) / imgHeight
    imgHeight = pdfHeight - margin * 2
    const adjustedWidth = imgWidth * scale
    const imgX = (pdfWidth - adjustedWidth) / 2
    const imgY = margin
    pdf.addImage(resolvedImgData, 'PNG', imgX, imgY, adjustedWidth, imgHeight, undefined, 'FAST')
  } else {
    const imgY = (pdfHeight - imgHeight) / 2
    pdf.addImage(resolvedImgData, 'PNG', margin, imgY, imgWidth, imgHeight, undefined, 'FAST')
  }

  return pdf
}

export async function generateSeatAssets(
  seatMap: SeatEntry[],
  layout?: SeatLayout | null
): Promise<GeneratedSeatAssets | null> {
  const canvas = renderSeatMapToCanvas(seatMap, layout)
  if (!canvas) return null

  const pngDataUrl = canvas.toDataURL('image/png')
  const pngBlob = await new Promise<Blob | null>(resolve =>
    canvas.toBlob(resolve, 'image/png')
  )
  if (!pngBlob) return null

  const pdf = createPdfFromCanvas(canvas, pngDataUrl)
  const pdfBlob = pdf.output('blob')

  const imageFile = new File([pngBlob], 'seat-map.png', { type: 'image/png' })
  const pdfFile = new File([pdfBlob], 'seat-map.pdf', { type: 'application/pdf' })

  return { imageFile, pdfFile, pngDataUrl, pdf }
}
