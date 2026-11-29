import { Box, Button, Card, IconButton, Stack, Switch, TextField, ToggleButton, ToggleButtonGroup, Typography } from '@mui/material';
import AddOutlined from '@mui/icons-material/AddOutlined';
import DeleteOutline from '@mui/icons-material/DeleteOutlined';
import { ALL_DAYS, translate, WELCOME_LIMITS, type MediaAsset, type WelcomeAssetRef, type WelcomePromotion } from '@hle/shared';
import { MediaField } from './MediaField';
import { newId } from './TilesEditor';
import { TranslationField } from './TranslationField';

const DAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

interface Props {
  promotions: WelcomePromotion[];
  language: string;
  fallback: string;
  assets: Record<string, WelcomeAssetRef>;
  disabled: boolean;
  onChange: (promotions: WelcomePromotion[]) => void;
  onAsset: (asset: MediaAsset) => void;
}

/** Offers shown on their days until their end time, e.g. a dinner offer or a 17:00–19:00 happy hour. */
export function PromotionsEditor({ promotions, language, fallback, assets, disabled, onChange, onAsset }: Props) {
  const set = (i: number, patch: Partial<WelcomePromotion>) => onChange(promotions.map((p, n) => (n === i ? { ...p, ...patch } : p)));
  return (
    <Stack spacing={1.5}>
      {promotions.length === 0 && <Typography variant="body2" color="text.secondary">No promotions yet.</Typography>}
      {promotions.map((p, i) => {
        const name = translate(p.title, language, fallback) || `Promotion ${i + 1}`;
        return (
          <Card key={p.id} variant="outlined" sx={{ p: 2 }}>
            <Stack spacing={2}>
              <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
                <Switch size="small" checked={p.enabled} disabled={disabled} onChange={(e) => set(i, { enabled: e.target.checked })} slotProps={{ input: { 'aria-label': `Show ${name}` } }} />
                <Typography variant="body2" sx={{ flex: 1, fontWeight: 500 }} noWrap>{name}</Typography>
                <IconButton size="small" aria-label={`Delete ${name}`} disabled={disabled} onClick={() => onChange(promotions.filter((_x, n) => n !== i))}><DeleteOutline fontSize="small" /></IconButton>
              </Stack>
              <TranslationField label="Title" value={p.title} language={language} fallback={fallback} maxLength={WELCOME_LIMITS.title} disabled={disabled} required placeholder="e.g. Happy hour at the bar" onChange={(title) => set(i, { title })} />
              <TranslationField label="Details" value={p.body} language={language} fallback={fallback} maxLength={WELCOME_LIMITS.text} disabled={disabled} multiline minRows={2} onChange={(body) => set(i, { body })} />
              <MediaField label="Image" kind="image" value={p.imageAssetId} assets={assets} disabled={disabled} onChange={(id, a) => { if (a) onAsset(a); set(i, { imageAssetId: id }); }} />
              <Box>
                <Typography variant="subtitle2" sx={{ mb: 1 }}>Days</Typography>
                <ToggleButtonGroup size="small" value={p.daysOfWeek} disabled={disabled} onChange={(_e, days: number[]) => days.length && set(i, { daysOfWeek: [...days].sort() })} aria-label="Days">
                  {ALL_DAYS.map((d) => <ToggleButton key={d} value={d} aria-label={DAY_SHORT[d]}>{DAY_SHORT[d]}</ToggleButton>)}
                </ToggleButtonGroup>
              </Box>
              <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr 1fr', md: 'repeat(4, 1fr)' } }}>
                <TextField label="From time" type="time" value={p.startTime} disabled={disabled} onChange={(e) => set(i, { startTime: e.target.value })} />
                <TextField label="Until time" type="time" value={p.endTime} disabled={disabled} onChange={(e) => set(i, { endTime: e.target.value })} helperText={p.startTime === p.endTime ? 'All day' : undefined} />
                <TextField label="First day" type="date" value={p.startDate ?? ''} disabled={disabled} onChange={(e) => set(i, { startDate: e.target.value || null })} slotProps={{ inputLabel: { shrink: true } }} />
                <TextField label="Last day" type="date" value={p.endDate ?? ''} disabled={disabled} onChange={(e) => set(i, { endDate: e.target.value || null })} slotProps={{ inputLabel: { shrink: true } }} error={!!p.startDate && !!p.endDate && p.endDate < p.startDate} />
              </Box>
            </Stack>
          </Card>
        );
      })}
      <Box>
        <Button
          startIcon={<AddOutlined />}
          disabled={disabled || promotions.length >= WELCOME_LIMITS.promotions}
          onClick={() => onChange([...promotions, { id: newId(), enabled: true, title: {}, body: {}, imageAssetId: null, startDate: null, endDate: null, daysOfWeek: [...ALL_DAYS], startTime: '00:00', endTime: '00:00' }])}
        >
          Add promotion
        </Button>
      </Box>
    </Stack>
  );
}
