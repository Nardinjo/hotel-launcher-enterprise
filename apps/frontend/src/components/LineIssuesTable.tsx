import { Box, Table, TableBody, TableCell, TableHead, TableRow } from '@mui/material';

/** Problems found in an imported file, by line. */
export function LineIssuesTable({ issues }: { issues: { line: number; message: string }[] }) {
  return (
    <Box sx={{ maxHeight: 280, overflowY: 'auto' }}>
      <Table size="small" stickyHeader>
        <TableHead>
          <TableRow>
            <TableCell sx={{ width: 80 }}>Line</TableCell>
            <TableCell>Problem</TableCell>
          </TableRow>
        </TableHead>
        <TableBody>
          {issues.map((e, i) => (
            <TableRow key={i}>
              <TableCell sx={{ fontVariantNumeric: 'tabular-nums' }}>{e.line}</TableCell>
              <TableCell>{e.message}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </Box>
  );
}
