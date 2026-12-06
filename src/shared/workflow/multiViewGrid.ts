export type ContactSheetLayout = '2x2' | '3x2'
export interface GridViewSlot { id: string; title: string; roomName: string; description?: string }
export interface GridCellBox { index: number; col: number; row: number; x: number; y: number; width: number; height: number }
export interface ContactSheetSpec {
  layout: ContactSheetLayout; cols: number; rows: number; cellWidth: number; cellHeight: number
  gutterPx: number; totalWidth: number; totalHeight: number; cells: GridCellBox[]
}

export function computeContactSheetSpec(
  layout: ContactSheetLayout = '2x2',
  options?: { cellWidth?: number; cellHeight?: number; gutterPx?: number }
): ContactSheetSpec {
  const cols = layout === '3x2' ? 3 : 2
  const rows = 2
  const cellWidth = options?.cellWidth ?? (layout === '3x2' ? 512 : 768)
  const cellHeight = options?.cellHeight ?? 512
  const gutterPx = options?.gutterPx ?? 12
  const cells: GridCellBox[] = []
  for (let r = 0, idx = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      cells.push({ index: idx++, col: c, row: r, x: c * (cellWidth + gutterPx), y: r * (cellHeight + gutterPx), width: cellWidth, height: cellHeight })
    }
  }
  return { layout, cols, rows, cellWidth, cellHeight, gutterPx, totalWidth: cols * cellWidth + (cols - 1) * gutterPx, totalHeight: rows * cellHeight + (rows - 1) * gutterPx, cells }
}
