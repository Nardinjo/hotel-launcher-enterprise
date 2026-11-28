import { useMemo } from 'react';
import { Box, Checkbox, FormControlLabel, Paper, Stack, Typography } from '@mui/material';
import type { Permission, PermissionKey } from '@hle/shared';

interface Props {
  catalog: Permission[];
  value: PermissionKey[];
  onChange: (next: PermissionKey[]) => void;
  disabled?: boolean;
  /** Permissions the editor holds; others are shown but cannot be toggled. */
  grantable: (key: PermissionKey) => boolean;
}

export function PermissionMatrix({ catalog, value, onChange, disabled, grantable }: Props) {
  const groups = useMemo(() => {
    const map = new Map<string, { label: string; items: Permission[] }>();
    for (const p of catalog) {
      const g = map.get(p.group) ?? { label: p.groupLabel, items: [] };
      g.items.push(p);
      map.set(p.group, g);
    }
    return [...map.entries()];
  }, [catalog]);

  const selected = new Set(value);
  const toggle = (keys: PermissionKey[], on: boolean) => {
    const next = new Set(selected);
    for (const k of keys) {
      if (!grantable(k)) continue;
      if (on) next.add(k);
      else next.delete(k);
    }
    onChange([...next].sort());
  };

  return (
    <Box sx={{ display: 'grid', gap: 1.5, gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' } }}>
      {groups.map(([group, { label, items }]) => {
        const keys = items.map((i) => i.key);
        const count = keys.filter((k) => selected.has(k)).length;
        return (
          <Paper key={group} variant="outlined" sx={{ p: 1.5 }}>
            <FormControlLabel
              disabled={disabled}
              control={
                <Checkbox
                  size="small"
                  checked={count === keys.length}
                  indeterminate={count > 0 && count < keys.length}
                  onChange={(e) => toggle(keys, e.target.checked)}
                />
              }
              label={<Typography variant="subtitle2">{label}</Typography>}
            />
            <Stack sx={{ pl: 3.5 }}>
              {items.map((p) => (
                <FormControlLabel
                  key={p.key}
                  disabled={disabled || !grantable(p.key)}
                  control={<Checkbox size="small" checked={selected.has(p.key)} onChange={(e) => toggle([p.key], e.target.checked)} />}
                  label={
                    <Box>
                      <Typography variant="body2">{p.description}</Typography>
                      <Typography variant="caption" color="text.secondary" sx={{ fontFamily: 'monospace' }}>{p.key}</Typography>
                    </Box>
                  }
                  sx={{ alignItems: 'flex-start', '& .MuiCheckbox-root': { pt: 0.5 } }}
                />
              ))}
            </Stack>
          </Paper>
        );
      })}
    </Box>
  );
}
