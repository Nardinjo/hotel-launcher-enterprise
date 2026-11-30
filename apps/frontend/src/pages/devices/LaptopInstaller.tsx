import { useState } from 'react';
import { IconButton, Stack, Tooltip, Typography } from '@mui/material';
import ContentCopyOutlined from '@mui/icons-material/ContentCopyOutlined';

export const INSTALLER_URL = 'https://raw.githubusercontent.com/Nardinjo/hotel-launcher-enterprise/main/tools/tv-installer/hle-tv-installer.py';

function Command({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <Stack direction="row" spacing={1} sx={{ alignItems: 'center', p: 1, bgcolor: 'action.hover', borderRadius: 1 }}>
      <Typography component="code" variant="body2" sx={{ fontFamily: 'monospace', flex: 1, wordBreak: 'break-all' }}>{text}</Typography>
      <Tooltip title={copied ? 'Copied' : 'Copy'}>
        <IconButton size="small" aria-label="Copy command" onClick={() => void navigator.clipboard?.writeText(text).then(() => setCopied(true))}>
          <ContentCopyOutlined fontSize="small" />
        </IconButton>
      </Tooltip>
    </Stack>
  );
}

/** Steps for the laptop installer, needed only for a hotel's first TV (later TVs are set up by a TV that has Hotel Launcher). */
export function LaptopInstaller() {
  return (
    <Stack spacing={1.5}>
      <Typography variant="body2">
        A browser cannot install apps on a TV, so the first TV of a hotel is set up from a laptop (Mac or Windows) on the hotel&apos;s network.
        After that, that TV sets up the others and the laptop is not needed.
      </Typography>
      <Typography variant="body2">
        On the TV, once: turn on <strong>Developer options</strong> (press <em>Build</em> 7 times under Settings &gt; About), then{' '}
        <strong>USB debugging</strong> and <strong>Network debugging</strong>.
      </Typography>
      <Typography variant="body2">On the laptop, in Terminal, run these one at a time:</Typography>
      <Command text={`curl -fsSLO ${INSTALLER_URL}`} />
      <Command text="python3 hle-tv-installer.py" />
      <Typography variant="body2" color="text.secondary">
        It needs adb (on a Mac: <code>brew install android-platform-tools</code>).
      </Typography>
    </Stack>
  );
}
