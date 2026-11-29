import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { Table, TableBody, TableCell, TableContainer, TableRow } from '@mui/material';
import { SpacerRow, useVirtualRows, VIRTUAL_ROWS_THRESHOLD } from '../src/components/VirtualRows';
import { responsiveImage } from '../src/utils/images';

function Rows({ count }: { count: number }) {
  const rows = Array.from({ length: count }, (_, i) => `Room ${i + 1}`);
  const v = useVirtualRows(rows.length);
  return (
    <TableContainer ref={v.scrollRef} sx={{ maxHeight: v.maxHeight }}>
      <Table {...v.tableProps}>
        <TableBody>
          <SpacerRow height={v.padTop} colSpan={1} />
          {v.indexes.map((i) => (
            <TableRow key={i} ref={v.measure} data-index={i}>
              <TableCell>{rows[i]}</TableCell>
            </TableRow>
          ))}
          <SpacerRow height={v.padBottom} colSpan={1} />
        </TableBody>
      </Table>
    </TableContainer>
  );
}

describe('useVirtualRows', () => {
  it('renders short lists in full', () => {
    render(<Rows count={40} />);
    expect(screen.getAllByRole('row')).toHaveLength(40);
    expect(screen.getByRole('table').getAttribute('aria-rowcount')).toBeNull();
  });

  it('renders only part of a long list and keeps the row count for screen readers', () => {
    render(<Rows count={5000} />);
    // jsdom has no layout, so the visible window is empty; the point is that 5,000 rows are not.
    expect(screen.queryAllByRole('row').length).toBeLessThan(VIRTUAL_ROWS_THRESHOLD);
    expect(screen.getByRole('table').getAttribute('aria-rowcount')).toBe('5001');
  });
});

describe('responsiveImage', () => {
  it('asks the server for copies near the shown width', () => {
    expect(responsiveImage('/media/library/a.jpg', 320)).toEqual({
      src: '/media/library/a.jpg?w=320',
      srcSet: '/media/library/a.jpg?w=160 160w, /media/library/a.jpg?w=320 320w, /media/library/a.jpg?w=480 480w, /media/library/a.jpg?w=960 960w',
      sizes: '320px',
    });
  });

  it('leaves images from other sites alone', () => {
    expect(responsiveImage('https://logos.example/news.png', 32)).toEqual({ src: 'https://logos.example/news.png' });
  });
});
