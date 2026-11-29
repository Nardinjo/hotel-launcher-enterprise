import type { ReactNode } from 'react';
import { Box, Button, IconButton, Stack, Tooltip, Typography } from '@mui/material';
import KeyboardArrowUp from '@mui/icons-material/KeyboardArrowUp';
import KeyboardArrowDown from '@mui/icons-material/KeyboardArrowDown';
import KeyboardArrowLeft from '@mui/icons-material/KeyboardArrowLeft';
import KeyboardArrowRight from '@mui/icons-material/KeyboardArrowRight';
import ArrowBack from '@mui/icons-material/ArrowBack';
import HomeOutlined from '@mui/icons-material/HomeOutlined';
import MenuIcon from '@mui/icons-material/Menu';
import VolumeUp from '@mui/icons-material/VolumeUp';
import VolumeDown from '@mui/icons-material/VolumeDown';
import VolumeOff from '@mui/icons-material/VolumeOff';
import PlayArrow from '@mui/icons-material/PlayArrow';
import type { AssistKey } from '@hle/shared';

const LABELS: Partial<Record<AssistKey, string>> = {
  up: 'Up (↑)', down: 'Down (↓)', left: 'Left (←)', right: 'Right (→)', back: 'Back (Backspace or Esc)', home: 'Home (H)', menu: 'Menu (M)',
  volume_up: 'Volume up (+)', volume_down: 'Volume down (−)', mute: 'Mute (X)', play_pause: 'Play or pause (Space)',
};

function Key({ k, onPress, disabled, children }: { k: AssistKey; onPress: (k: AssistKey) => void; disabled: boolean; children: ReactNode }) {
  return (
    <Tooltip title={LABELS[k] ?? k}>
      <span>
        <IconButton aria-label={LABELS[k] ?? k} onClick={() => onPress(k)} disabled={disabled} sx={{ border: 1, borderColor: 'divider' }}>
          {children}
        </IconButton>
      </span>
    </Tooltip>
  );
}

/** An on-screen TV remote. Every button names its keyboard shortcut. */
export function RemotePad({ onPress, disabled }: { onPress: (k: AssistKey) => void; disabled: boolean }) {
  const key = (k: AssistKey, icon: ReactNode) => <Key k={k} onPress={onPress} disabled={disabled}>{icon}</Key>;
  return (
    <Stack spacing={2} sx={{ alignItems: 'center' }}>
      <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(3, auto)', gap: 1, alignItems: 'center', justifyItems: 'center' }}>
        <span />
        {key('up', <KeyboardArrowUp />)}
        <span />
        {key('left', <KeyboardArrowLeft />)}
        <Tooltip title="OK (Enter)">
          <span>
            <Button variant="contained" onClick={() => onPress('ok')} disabled={disabled} sx={{ minWidth: 56, height: 56, borderRadius: '50%' }}>OK</Button>
          </span>
        </Tooltip>
        {key('right', <KeyboardArrowRight />)}
        <span />
        {key('down', <KeyboardArrowDown />)}
        <span />
      </Box>
      <Stack direction="row" spacing={1}>
        {key('back', <ArrowBack />)}
        {key('home', <HomeOutlined />)}
        {key('menu', <MenuIcon />)}
        {key('play_pause', <PlayArrow />)}
      </Stack>
      <Stack direction="row" spacing={1}>
        {key('volume_down', <VolumeDown />)}
        {key('mute', <VolumeOff />)}
        {key('volume_up', <VolumeUp />)}
      </Stack>
      <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
        <Tooltip title="Channel down (Page Down)"><span><Button size="small" variant="outlined" disabled={disabled} onClick={() => onPress('channel_down')}>CH −</Button></span></Tooltip>
        <Tooltip title="Channel up (Page Up)"><span><Button size="small" variant="outlined" disabled={disabled} onClick={() => onPress('channel_up')}>CH +</Button></span></Tooltip>
      </Stack>
      <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: 0.5 }}>
        {(['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'] as AssistKey[]).map((d) => (
          <Button key={d} size="small" variant="outlined" disabled={disabled} onClick={() => onPress(d)} aria-label={`Digit ${d}`} sx={{ minWidth: 40 }}>{d}</Button>
        ))}
      </Box>
      <Typography variant="caption" color="text.secondary" sx={{ textAlign: 'center' }}>
        Click the screen to use your keyboard: arrows, Enter, Backspace, digits.
      </Typography>
    </Stack>
  );
}
