import { TableCell, TableSortLabel } from '@mui/material';

interface Props<K extends string> {
  label: string;
  column: K;
  sort: K;
  order: 'asc' | 'desc';
  onSort: (column: K, order: 'asc' | 'desc') => void;
}

export function SortableHeader<K extends string>({ label, column, sort, order, onSort }: Props<K>) {
  const active = sort === column;
  return (
    <TableCell sortDirection={active ? order : false}>
      <TableSortLabel active={active} direction={active ? order : 'asc'} onClick={() => onSort(column, active && order === 'asc' ? 'desc' : 'asc')}>
        {label}
      </TableSortLabel>
    </TableCell>
  );
}
