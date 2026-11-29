import { useState } from 'react';
import { Box, Button, Chip, FormControlLabel, IconButton, Stack, Switch, TextField, Typography } from '@mui/material';
import AddOutlined from '@mui/icons-material/AddOutlined';
import ArrowDownward from '@mui/icons-material/ArrowDownward';
import ArrowUpward from '@mui/icons-material/ArrowUpward';
import DeleteOutline from '@mui/icons-material/DeleteOutlined';
import { KNOWN_STREAMING_APPS, type StreamingApp, type StreamingSettings } from '@hle/shared';

/** Same rule as the server: an Android package name such as com.netflix.ninja. */
const PACKAGE = /^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z][A-Za-z0-9_]*)+$/;

const move = <T,>(list: T[], from: number, to: number) => {
  const next = [...list];
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item!);
  return next;
};

interface Props {
  value: StreamingSettings;
  disabled: boolean;
  onChange: (v: StreamingSettings) => void;
}

/** The apps the TV's Streaming card lists first, in order; plus whether other installed apps show too. */
export function StreamingEditor({ value, disabled, onChange }: Props) {
  const [pkg, setPkg] = useState('');
  const [label, setLabel] = useState('');
  const [hide, setHide] = useState('');
  const taken = new Set(value.apps.map((a) => a.packageName));
  const suggestions = KNOWN_STREAMING_APPS.filter((a) => !taken.has(a.packageName));
  const setApps = (apps: StreamingApp[]) => onChange({ ...value, apps });
  const pkgError = pkg.trim() !== '' && (!PACKAGE.test(pkg.trim()) || taken.has(pkg.trim()));

  const add = () => {
    if (pkgError || !pkg.trim()) return;
    setApps([...value.apps, { packageName: pkg.trim(), label: label.trim() }]);
    setPkg('');
    setLabel('');
  };
  const addHidden = () => {
    const p = hide.trim();
    if (!PACKAGE.test(p) || value.hiddenPackages.includes(p)) return;
    onChange({ ...value, hiddenPackages: [...value.hiddenPackages, p] });
    setHide('');
  };

  return (
    <Stack spacing={2}>
      {value.apps.length === 0 && <Typography variant="body2" color="text.secondary">No apps chosen yet. Add the ones your TVs have below.</Typography>}
      {value.apps.map((a, i) => (
        <Box key={a.packageName} sx={{ display: 'grid', gap: 1, gridTemplateColumns: { xs: '1fr auto', sm: '1fr 1fr auto' }, alignItems: 'center' }}>
          <TextField size="small" label="Name on the TV" value={a.label} placeholder="The app's own name" disabled={disabled}
            onChange={(e) => setApps(value.apps.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))} slotProps={{ htmlInput: { maxLength: 40 } }} />
          <Typography variant="body2" color="text.secondary" sx={{ display: { xs: 'none', sm: 'block' }, fontFamily: 'monospace', overflowWrap: 'anywhere' }}>{a.packageName}</Typography>
          <Stack direction="row">
            <IconButton size="small" aria-label={`Move ${a.label || a.packageName} up`} disabled={disabled || i === 0} onClick={() => setApps(move(value.apps, i, i - 1))}><ArrowUpward fontSize="small" /></IconButton>
            <IconButton size="small" aria-label={`Move ${a.label || a.packageName} down`} disabled={disabled || i === value.apps.length - 1} onClick={() => setApps(move(value.apps, i, i + 1))}><ArrowDownward fontSize="small" /></IconButton>
            <IconButton size="small" aria-label={`Remove ${a.label || a.packageName}`} disabled={disabled} onClick={() => setApps(value.apps.filter((_x, j) => j !== i))}><DeleteOutline fontSize="small" /></IconButton>
          </Stack>
        </Box>
      ))}

      {suggestions.length > 0 && (
        <Box>
          <Typography variant="subtitle2" sx={{ mb: 1 }}>Add a popular app</Typography>
          <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 1 }}>
            {suggestions.map((a) => (
              <Chip key={a.packageName} label={a.label} icon={<AddOutlined />} variant="outlined" disabled={disabled} onClick={() => setApps([...value.apps, a])} />
            ))}
          </Stack>
        </Box>
      )}

      <Box sx={{ display: 'grid', gap: 1, gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr auto' }, alignItems: 'start' }}>
        <TextField size="small" label="Other app (package name)" placeholder="e.g. com.iptv.player" value={pkg} disabled={disabled} onChange={(e) => setPkg(e.target.value)}
          error={pkgError} helperText={pkgError ? (taken.has(pkg.trim()) ? 'Already in the list' : 'Looks like com.company.app') : 'Shown in the TV fleet under each TV\'s apps'} />
        <TextField size="small" label="Name on the TV" value={label} disabled={disabled} onChange={(e) => setLabel(e.target.value)} slotProps={{ htmlInput: { maxLength: 40 } }} />
        <Button startIcon={<AddOutlined />} disabled={disabled || !pkg.trim() || pkgError} onClick={add}>Add</Button>
      </Box>

      <FormControlLabel control={<Switch checked={value.showOtherApps} disabled={disabled} onChange={(e) => onChange({ ...value, showOtherApps: e.target.checked })} />}
        label="Also show every other app installed on the TV" />
      {value.showOtherApps && (
        <Box>
          <Typography variant="subtitle2" sx={{ mb: 1 }}>Never show</Typography>
          <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 1, mb: value.hiddenPackages.length ? 1 : 0 }}>
            {value.hiddenPackages.map((p) => (
              <Chip key={p} label={p} disabled={disabled} onDelete={() => onChange({ ...value, hiddenPackages: value.hiddenPackages.filter((x) => x !== p) })} />
            ))}
          </Stack>
          <Stack direction="row" spacing={1}>
            <TextField size="small" label="Package name to hide" value={hide} disabled={disabled} onChange={(e) => setHide(e.target.value)} sx={{ flex: 1 }}
              error={hide.trim() !== '' && !PACKAGE.test(hide.trim())} />
            <Button disabled={disabled || !PACKAGE.test(hide.trim())} onClick={addHidden}>Hide</Button>
          </Stack>
        </Box>
      )}
    </Stack>
  );
}
