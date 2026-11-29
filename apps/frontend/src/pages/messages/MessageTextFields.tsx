import { useState } from 'react';
import { Controller, useFieldArray, useFormContext } from 'react-hook-form';
import { Box, Button, Card, CardContent, IconButton, Menu, MenuItem, Stack, TextField, Tooltip, Typography } from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import Close from '@mui/icons-material/Close';
import { MESSAGE_BODY_MAX, MESSAGE_TITLE_MAX } from '@hle/shared';
import { languageName } from '../../utils/languages';
import type { ContentValues } from './messageForm';

const PLACEHOLDERS = [
  { token: '{guest}', label: 'Guest name' },
  { token: '{room}', label: 'Room number' },
];

/**
 * Title and text of a message, with buttons that add the guest's name or room number, and the
 * same text in other languages. Used inside a form whose values extend ContentValues.
 */
export function MessageTextFields({ languages }: { languages: string[] }) {
  const { control, getValues, setValue, formState: { errors } } = useFormContext<ContentValues>();
  const translations = useFieldArray({ control, name: 'translations' });
  const [menu, setMenu] = useState<HTMLElement | null>(null);
  const used = new Set(translations.fields.map((f) => f.language));
  const available = languages.filter((l) => !used.has(l));
  const insert = (token: string) => {
    const body = getValues('body');
    setValue('body', `${body}${body && !body.endsWith(' ') ? ' ' : ''}${token}`, { shouldValidate: true, shouldDirty: true });
  };

  return (
    <Stack spacing={2}>
      <Controller name="title" control={control} render={({ field }) => (
        <TextField {...field} label="Title" required error={!!errors.title} helperText={errors.title?.message} slotProps={{ htmlInput: { maxLength: MESSAGE_TITLE_MAX } }} />
      )} />
      <Box>
        <Controller name="body" control={control} render={({ field }) => (
          <TextField
            {...field}
            fullWidth
            label="Message"
            required
            multiline
            minRows={4}
            error={!!errors.body}
            helperText={errors.body?.message ?? `${field.value.length} / ${MESSAGE_BODY_MAX}`}
            slotProps={{ htmlInput: { maxLength: MESSAGE_BODY_MAX } }}
          />
        )} />
        <Stack direction="row" spacing={1} sx={{ mt: 0.5, alignItems: 'center', flexWrap: 'wrap' }}>
          <Typography variant="caption" color="text.secondary">Insert:</Typography>
          {PLACEHOLDERS.map((p) => (
            <Tooltip key={p.token} title={`Each TV shows its own ${p.label.toLowerCase()} here`}>
              <Button size="small" onClick={() => insert(p.token)}>{p.label}</Button>
            </Tooltip>
          ))}
        </Stack>
      </Box>

      {translations.fields.map((f, i) => (
        <Card key={f.id} variant="outlined">
          <CardContent>
            <Stack direction="row" sx={{ alignItems: 'center', mb: 1.5 }}>
              <Typography variant="subtitle2" sx={{ flex: 1 }}>{languageName(f.language)}</Typography>
              <IconButton size="small" aria-label={`Remove ${languageName(f.language)}`} onClick={() => translations.remove(i)}><Close fontSize="small" /></IconButton>
            </Stack>
            <Stack spacing={2}>
              <Controller name={`translations.${i}.title`} control={control} render={({ field }) => (
                <TextField {...field} label={`Title (${languageName(f.language)})`} error={!!errors.translations?.[i]?.title} helperText={errors.translations?.[i]?.title?.message} slotProps={{ htmlInput: { maxLength: MESSAGE_TITLE_MAX } }} />
              )} />
              <Controller name={`translations.${i}.body`} control={control} render={({ field }) => (
                <TextField {...field} label={`Message (${languageName(f.language)})`} multiline minRows={3} error={!!errors.translations?.[i]?.body} helperText={errors.translations?.[i]?.body?.message} slotProps={{ htmlInput: { maxLength: MESSAGE_BODY_MAX } }} />
              )} />
            </Stack>
          </CardContent>
        </Card>
      ))}
      <Box>
        <Button startIcon={<AddIcon />} onClick={(e) => setMenu(e.currentTarget)} disabled={!available.length}>Add translation</Button>
        <Typography variant="caption" color="text.secondary" component="div">
          Guests see their language when there is one, otherwise the text above.
        </Typography>
        <Menu anchorEl={menu} open={!!menu} onClose={() => setMenu(null)}>
          {available.map((l) => (
            <MenuItem key={l} onClick={() => { translations.append({ language: l, title: getValues('title'), body: getValues('body') }); setMenu(null); }}>
              {languageName(l)}
            </MenuItem>
          ))}
        </Menu>
      </Box>
    </Stack>
  );
}
