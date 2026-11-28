import { Box, Stack, TextField } from '@mui/material';
import { HEX_COLOR_PATTERN } from '@hle/shared';

interface Props {
  label: string;
  value: string;
  onChange: (hex: string) => void;
  disabled?: boolean;
  helperText?: string;
}

/** A colour swatch picker next to a #RRGGBB text field; both edit the same value. */
export function ColorField({ label, value, onChange, disabled, helperText }: Props) {
  const valid = HEX_COLOR_PATTERN.test(value);
  return (
    <Stack direction="row" spacing={1.5} sx={{ alignItems: 'flex-start' }}>
      <Box
        component="input"
        type="color"
        value={valid ? value : '#000000'}
        disabled={disabled}
        onChange={(e: React.ChangeEvent<HTMLInputElement>) => onChange(e.target.value.toUpperCase())}
        aria-label={`Pick ${label.toLowerCase()}`}
        sx={{ width: 48, height: 40, mt: 0.5, p: 0, border: 0, bgcolor: 'transparent', cursor: disabled ? 'default' : 'pointer', flexShrink: 0 }}
      />
      <TextField
        label={label}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value.trim())}
        error={!valid}
        helperText={valid ? helperText : 'Use a colour like #1A2B3C'}
        sx={{ flex: 1 }}
        slotProps={{ htmlInput: { maxLength: 7, spellCheck: false } }}
      />
    </Stack>
  );
}
