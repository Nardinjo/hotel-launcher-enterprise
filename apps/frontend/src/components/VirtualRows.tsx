import { useRef } from 'react';
import { TableCell, TableRow } from '@mui/material';
import { useVirtualizer } from '@tanstack/react-virtual';

/** Lists longer than this render only the rows in view (plus a few), however long they get. */
export const VIRTUAL_ROWS_THRESHOLD = 100;

/** Height of the scroll area once a table is virtual; shorter tables keep growing with the page. */
const VIRTUAL_MAX_HEIGHT = 'min(70vh, 760px)';

/**
 * Renders only the visible rows of a long table. Put `scrollRef` on the TableContainer, render
 * `rows[i]` for each of `indexes` with `ref={measure}` and `data-index={i}` on the row, and put
 * `<SpacerRow>`s of `padTop` and `padBottom` around them. Short lists render in full.
 */
export function useVirtualRows(count: number, estimateRowHeight = 53) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const virtual = count > VIRTUAL_ROWS_THRESHOLD;
  const virtualizer = useVirtualizer({
    count: virtual ? count : 0,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => estimateRowHeight,
    overscan: 12,
  });
  const items = virtual ? virtualizer.getVirtualItems() : [];
  return {
    scrollRef,
    virtual,
    indexes: virtual ? items.map((i) => i.index) : Array.from({ length: count }, (_, i) => i),
    padTop: items[0]?.start ?? 0,
    padBottom: virtual ? Math.max(0, virtualizer.getTotalSize() - (items.at(-1)?.end ?? 0)) : 0,
    measure: virtualizer.measureElement,
    /** For the TableContainer's sx. */
    maxHeight: virtual ? VIRTUAL_MAX_HEIGHT : undefined,
    /** For the Table: screen readers still learn how many rows there are (header included). */
    tableProps: virtual ? { 'aria-rowcount': count + 1 } : {},
  };
}

/** Empty space standing in for the rows above or below the visible ones. */
export function SpacerRow({ height, colSpan }: { height: number; colSpan: number }) {
  if (height <= 0) return null;
  return (
    <TableRow aria-hidden>
      <TableCell colSpan={colSpan} sx={{ p: 0, border: 0, height }} />
    </TableRow>
  );
}
