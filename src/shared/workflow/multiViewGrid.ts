/**
 * 多视角宫格拼图一致性引擎（借鉴 Lynkvis AI 橙绘核心工作流）
 *
 * 将 4 张（2×2）或 6 张（3×2）3D 白模/机位截图拼成一张联系表大图，
 * 单次同框渲染锁定全屋木饰面、石材纹理、色温与跨视角可见家具，
 * 再按精确像素边界切分并 Lanczos 高清放大为独立大图。
 */

export type ContactSheetLayout = '2x2' | '3x2'

export interface GridViewSlot {
  id: string
  title: string
  roomName: string
  /** 该视角核心描述（可选，拼入同生提示词） */
  description?: string
}

export interface GridCellBox {
  index: number
  col: number
  row: number
  /** 像素坐标 (x, y, width, height) */
  x: number
  y: number
  width: number
  height: number
}

export interface ContactSheetSpec {
  layout: ContactSheetLayout
  cols: number
  rows: number
  cellWidth: number
  cellHeight: number
  gutterPx: number
  totalWidth: number
  totalHeight: number
  cells: GridCellBox[]
}

export function computeContactSheetSpec(
  layout: ContactSheetLayout = '2x2',
  options?: { cellWidth?: number; cellHeight?: number; gutterPx?: number }
): ContactSheetSpec {
  const cols = layout === '3x2' ? 3 : 2
  const rows = 2
  const cellWidth = options?.cellWidth ?? (layout === '3x2' ? 512 : 768)
  const cellHeight = options?.cellHeight ?? (layout === '3x2' ? 512 : 512)
  const gutterPx = options?.gutterPx ?? 12

  const totalWidth = cols * cellWidth + (cols - 1) * gutterPx
  const totalHeight = rows * cellHeight + (rows - 1) * gutterPx
  const cells: GridCellBox[] = []

  let idx = 0
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      cells.push({
        index: idx++,
        col: c,
        row: r,
        x: c * (cellWidth + gutterPx),
        y: r * (cellHeight + gutterPx),
        width: cellWidth,
        height: cellHeight
      })
    }
  }

  return { layout, cols, rows, cellWidth, cellHeight, gutterPx, totalWidth, totalHeight, cells }
}

/**
 * 构建多视角同框一致性渲染提示词（锁定全局 CMF、色温与跨镜头家具连续性）
 */
export function buildMultiViewConsistencyPrompt(
  slots: GridViewSlot[],
  cmfBible: {
    styleName: string
    materials: string
    lightingMood: string
    exteriorContext?: string
  },
  layout: ContactSheetLayout = '2x2'
): string {
  const gridLabel = layout === '3x2' ? '3x2 six-panel' : '2x2 four-panel'
  const panelLines = slots
    .slice(0, layout === '3x2' ? 6 : 4)
    .map((s, i) => `Panel ${i + 1} (${s.roomName} — ${s.title}): ${s.description || 'Strictly preserve the exact 3D whitebox perspective, wall openings, and furniture placement.'}`)
    .join('\n')

  return [
    `Render this EXACT ${gridLabel} architectural interior contact-sheet grid in ONE unified photorealistic pass, strictly preserving the thin dark gutter dividers and the exact 3D whitebox geometry of EVERY panel without shifting panel boundaries.`,
    `Design Style: ${cmfBible.styleName}.`,
    `Global Locked CMF Palette (100% consistent across ALL panels): ${cmfBible.materials}.`,
    `Global Lighting & Atmosphere: ${cmfBible.lightingMood}.`,
    cmfBible.exteriorContext ? `Window Exterior Context (NO blown-out white voids): ${cmfBible.exteriorContext}.` : '',
    `Panel-by-Panel Camera Lock:`,
    panelLines,
    `Architectural Digest editorial photography, 24mm tilt-shift verticals, identical wood grain tone, marble veining, and cross-visible furniture across adjacent rooms, zero text, zero labels, zero watermarks.`
  ]
    .filter(Boolean)
    .join('\n')
}
