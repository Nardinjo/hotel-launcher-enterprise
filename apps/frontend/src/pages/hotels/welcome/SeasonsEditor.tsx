import { Box, Button, Card, IconButton, Stack, Switch, TextField, Typography } from '@mui/material';
import AddOutlined from '@mui/icons-material/AddOutlined';
import DeleteOutline from '@mui/icons-material/DeleteOutlined';
import { translate, WELCOME_LIMITS, type MediaAsset, type SeasonalWelcome, type WelcomeAssetRef } from '@hle/shared';
import { MediaField } from './MediaField';
import { newId } from './TilesEditor';
import { TranslationField } from './TranslationField';

interface Props {
  seasons: SeasonalWelcome[];
  language: string;
  fallback: string;
  assets: Record<string, WelcomeAssetRef>;
  disabled: boolean;
  onChange: (seasons: SeasonalWelcome[]) => void;
  onAsset: (asset: MediaAsset) => void;
}

/** Next 20–26 December, as the first suggestion. */
function christmasDates(): { startDate: string; endDate: string } {
  const now = new Date();
  const year = now.getMonth() === 11 && now.getDate() > 26 ? now.getFullYear() + 1 : now.getFullYear();
  return { startDate: `${year}-12-20`, endDate: `${year}-12-26` };
}

/** Welcomes for a season, e.g. Christmas: between their dates they change the welcome screen's title, message and photo. */
export function SeasonsEditor({ seasons, language, fallback, assets, disabled, onChange, onAsset }: Props) {
  const set = (i: number, patch: Partial<SeasonalWelcome>) => onChange(seasons.map((p, n) => (n === i ? { ...p, ...patch } : p)));
  return (
    <Stack spacing={1.5}>
      {seasons.length === 0 && <Typography variant="body2" color="text.secondary">No seasonal welcomes yet.</Typography>}
      {seasons.map((p, i) => {
        const name = translate(p.title, language, fallback) || `Season ${i + 1}`;
        return (
          <Card key={p.id} variant="outlined" sx={{ p: 2 }}>
            <Stack spacing={2}>
              <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
                <Switch size="small" checked={p.enabled} disabled={disabled} onChange={(e) => set(i, { enabled: e.target.checked })} slotProps={{ input: { 'aria-label': `Show ${name}` } }} />
                <Typography variant="body2" sx={{ flex: 1, fontWeight: 500 }} noWrap>{name}</Typography>
                <IconButton size="small" aria-label={`Delete ${name}`} disabled={disabled} onClick={() => onChange(seasons.filter((_x, n) => n !== i))}><DeleteOutline fontSize="small" /></IconButton>
              </Stack>
              <TranslationField label="Title over the name" value={p.title} language={language} fallback={fallback} maxLength={WELCOME_LIMITS.title} disabled={disabled} placeholder="e.g. Season's greetings" onChange={(title) => set(i, { title })} />
              <TranslationField label="Message" value={p.message} language={language} fallback={fallback} maxLength={WELCOME_LIMITS.text} disabled={disabled} multiline minRows={2}
                placeholder="e.g. We wish you a warm and peaceful Christmas with us." helperText="Shown in place of the welcome message. Empty keeps the welcome message." onChange={(message) => set(i, { message })} />
              <MediaField label="Photo" kind="image" value={p.photoAssetId} assets={assets} disabled={disabled} helperText="Shown in place of the hotel photo between the dates. Empty keeps the hotel photo."
                onChange={(id, a) => { if (a) onAsset(a); set(i, { photoAssetId: id }); }} />
              <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: '1fr 1fr' }}>
                <TextField label="First day" type="date" value={p.startDate} disabled={disabled} onChange={(e) => set(i, { startDate: e.target.value })} slotProps={{ inputLabel: { shrink: true } }} error={!p.startDate} />
                <TextField label="Last day" type="date" value={p.endDate} disabled={disabled} onChange={(e) => set(i, { endDate: e.target.value })} slotProps={{ inputLabel: { shrink: true } }}
                  error={!p.endDate || p.endDate < p.startDate} helperText={p.endDate && p.endDate < p.startDate ? 'Before the first day' : undefined} />
              </Box>
            </Stack>
          </Card>
        );
      })}
      <Box>
        <Button
          startIcon={<AddOutlined />}
          disabled={disabled || seasons.length >= WELCOME_LIMITS.seasons}
          onClick={() => onChange([...seasons, { id: newId(), enabled: true, title: { [fallback]: "Season's greetings" }, message: {}, photoAssetId: null, ...christmasDates() }])}
        >
          Add seasonal welcome
        </Button>
      </Box>
    </Stack>
  );
}
