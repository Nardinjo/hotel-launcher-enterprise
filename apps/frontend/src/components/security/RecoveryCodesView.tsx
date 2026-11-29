import { useState } from 'react';
import { Alert, Box, Button, Stack, Typography } from '@mui/material';
import ContentCopyOutlined from '@mui/icons-material/ContentCopyOutlined';
import DownloadOutlined from '@mui/icons-material/DownloadOutlined';
import { saveBlob } from '../../utils/download';

/** Recovery codes, shown once, with copy and download. */
export function RecoveryCodesView({ codes, account }: { codes: string[]; account: string }) {
  const [copied, setCopied] = useState(false);
  const text = `Recovery codes for ${account}\nEach code signs you in once if you lose your phone.\n\n${codes.join('\n')}\n`;
  return (
    <Stack spacing={2}>
      <Alert severity="warning">Save these codes somewhere safe, such as a password manager. Each one signs you in once without your phone. They are not shown again.</Alert>
      <Box component="ol" aria-label="Recovery codes" sx={{ m: 0, p: 2, borderRadius: 1, bgcolor: 'action.hover', display: 'grid', gridTemplateColumns: { xs: '1fr 1fr', sm: 'repeat(5, 1fr)' }, gap: 1, listStylePosition: 'inside' }}>
        {codes.map((c) => (
          <Typography key={c} component="li" sx={{ fontFamily: 'monospace', fontSize: 14 }}>{c}</Typography>
        ))}
      </Box>
      <Stack direction="row" spacing={1}>
        <Button size="small" startIcon={<ContentCopyOutlined />} onClick={() => void navigator.clipboard?.writeText(text).then(() => setCopied(true))}>{copied ? 'Copied' : 'Copy'}</Button>
        <Button size="small" startIcon={<DownloadOutlined />} onClick={() => saveBlob(new Blob([text], { type: 'text/plain' }), 'recovery-codes.txt')}>Download</Button>
      </Stack>
    </Stack>
  );
}
