import { useState } from 'react';
import { Box, Button, Card, Chip, IconButton, Menu, MenuItem, Stack, Switch, TextField, Tooltip, Typography } from '@mui/material';
import AddOutlined from '@mui/icons-material/AddOutlined';
import ArrowDownward from '@mui/icons-material/ArrowDownward';
import ArrowUpward from '@mui/icons-material/ArrowUpward';
import DeleteOutline from '@mui/icons-material/DeleteOutlined';
import ExpandLess from '@mui/icons-material/ExpandLess';
import ExpandMore from '@mui/icons-material/ExpandMore';
import { isLinkUrl, tileTitle, welcomeLabels, WELCOME_LIMITS, type MediaAsset, type WelcomeAssetRef, type WelcomeTile, type WelcomeTileKind } from '@hle/shared';
import { move } from '../../../utils/media';
import { MediaField } from './MediaField';
import { TranslationField } from './TranslationField';

export const KIND_LABELS: Record<WelcomeTileKind, string> = {
  about: 'About the hotel',
  hotel_info: 'Hotel info',
  dining: 'Restaurant / room service',
  spa: 'Spa',
  nearby: 'Things to do nearby',
  custom: 'Your own',
};

export const newId = () => (globalThis.crypto?.randomUUID?.() ?? Math.random().toString(36).slice(2)).replace(/-/g, '').slice(0, 12);

interface Props {
  tiles: WelcomeTile[];
  language: string;
  fallback: string;
  assets: Record<string, WelcomeAssetRef>;
  disabled: boolean;
  onChange: (tiles: WelcomeTile[]) => void;
  onAsset: (asset: MediaAsset) => void;
  /** Shows a tile open in the preview. */
  onPreview: (id: string | null) => void;
}

export function TilesEditor({ tiles, language, fallback, assets, disabled, onChange, onAsset, onPreview }: Props) {
  const [expanded, setExpanded] = useState<string | null>(null);
  const [menu, setMenu] = useState<HTMLElement | null>(null);
  const set = (i: number, patch: Partial<WelcomeTile>) => onChange(tiles.map((t, n) => (n === i ? { ...t, ...patch } : t)));
  const add = (kind: WelcomeTileKind) => {
    setMenu(null);
    const id = kind === 'custom' || tiles.some((t) => t.id === kind) ? newId() : kind;
    onChange([...tiles, { id, kind, enabled: true, title: kind === 'custom' ? { [fallback]: '' } : {}, body: {}, imageAssetId: null, items: [], links: [] }]);
    setExpanded(id);
    onPreview(id);
  };
  const builtIn = welcomeLabels(language);

  return (
    <Stack spacing={1}>
      {tiles.length === 0 && <Typography variant="body2" color="text.secondary">No tiles. Add one below.</Typography>}
      {tiles.map((t, i) => {
        const open = expanded === t.id;
        const title = tileTitle(t, language, fallback) || 'Untitled tile';
        return (
          <Card key={t.id} variant="outlined">
            <Stack direction="row" spacing={1} sx={{ alignItems: 'center', px: 1.5, py: 0.5 }}>
              <Switch size="small" checked={t.enabled} disabled={disabled} onChange={(e) => set(i, { enabled: e.target.checked })} slotProps={{ input: { 'aria-label': `Show ${title}` } }} />
              <Box sx={{ flex: 1, minWidth: 0 }}>
                <Typography variant="body2" noWrap sx={{ fontWeight: 500, opacity: t.enabled ? 1 : 0.6 }}>{title}</Typography>
              </Box>
              <Chip size="small" variant="outlined" label={KIND_LABELS[t.kind]} sx={{ display: { xs: 'none', sm: 'inline-flex' } }} />
              <IconButton size="small" aria-label={`Move ${title} up`} disabled={disabled || i === 0} onClick={() => onChange(move(tiles, i, i - 1))}><ArrowUpward fontSize="small" /></IconButton>
              <IconButton size="small" aria-label={`Move ${title} down`} disabled={disabled || i === tiles.length - 1} onClick={() => onChange(move(tiles, i, i + 1))}><ArrowDownward fontSize="small" /></IconButton>
              <Tooltip title="Delete"><span><IconButton size="small" aria-label={`Delete ${title}`} disabled={disabled} onClick={() => onChange(tiles.filter((_x, n) => n !== i))}><DeleteOutline fontSize="small" /></IconButton></span></Tooltip>
              <IconButton
                size="small"
                aria-label={`${open ? 'Close' : 'Edit'} ${title}`}
                aria-expanded={open}
                onClick={() => {
                  setExpanded(open ? null : t.id);
                  onPreview(open ? null : t.id);
                }}
              >
                {open ? <ExpandLess fontSize="small" /> : <ExpandMore fontSize="small" />}
              </IconButton>
            </Stack>
            {open && (
              <Stack spacing={2} sx={{ p: 2, pt: 1 }}>
                <TranslationField
                  label="Title"
                  value={t.title}
                  language={language}
                  fallback={fallback}
                  maxLength={WELCOME_LIMITS.title}
                  disabled={disabled}
                  onChange={(title) => set(i, { title })}
                  placeholder={t.kind === 'custom' ? 'e.g. Golf' : builtIn[`tile_${t.kind}` as const]}
                  required={t.kind === 'custom'}
                />
                <TranslationField label="Text" value={t.body} language={language} fallback={fallback} maxLength={WELCOME_LIMITS.text} disabled={disabled} onChange={(body) => set(i, { body })} multiline minRows={3} />
                <MediaField
                  label="Tile image"
                  kind="image"
                  value={t.imageAssetId}
                  assets={assets}
                  disabled={disabled}
                  onChange={(id, a) => {
                    if (a) onAsset(a);
                    set(i, { imageAssetId: id });
                  }}
                />
                <Box>
                  <Typography variant="subtitle2">{t.kind === 'dining' ? 'Menu' : 'List'}</Typography>
                  <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
                    {t.kind === 'dining' ? 'Dishes and drinks with prices, e.g. the room service menu.' : 'Optional: treatments, opening hours or places, with a price or detail on the right.'}
                  </Typography>
                  <Stack spacing={1}>
                    {t.items.map((item, n) => (
                      <Stack key={n} direction={{ xs: 'column', sm: 'row' }} spacing={1} sx={{ alignItems: { sm: 'flex-start' } }}>
                        <TranslationField size="small" label="Name" value={item.name} language={language} fallback={fallback} maxLength={WELCOME_LIMITS.itemName} disabled={disabled} sx={{ flex: 2 }} helperText=""
                          onChange={(name) => set(i, { items: t.items.map((x, m) => (m === n ? { ...x, name } : x)) })} />
                        <TranslationField size="small" label="Description" value={item.description} language={language} fallback={fallback} maxLength={WELCOME_LIMITS.itemDescription} disabled={disabled} sx={{ flex: 3 }} helperText=""
                          onChange={(description) => set(i, { items: t.items.map((x, m) => (m === n ? { ...x, description } : x)) })} />
                        <TextField size="small" label="Price" value={item.price} disabled={disabled} sx={{ width: { sm: 110 } }} slotProps={{ htmlInput: { maxLength: WELCOME_LIMITS.price } }}
                          onChange={(e) => set(i, { items: t.items.map((x, m) => (m === n ? { ...x, price: e.target.value } : x)) })} />
                        <IconButton size="small" aria-label={`Remove item ${n + 1}`} disabled={disabled} onClick={() => set(i, { items: t.items.filter((_x, m) => m !== n) })}><DeleteOutline fontSize="small" /></IconButton>
                      </Stack>
                    ))}
                  </Stack>
                  <Button size="small" startIcon={<AddOutlined />} disabled={disabled || t.items.length >= WELCOME_LIMITS.tileItems} onClick={() => set(i, { items: [...t.items, { name: {}, description: {}, price: '' }] })} sx={{ mt: 1 }}>
                    Add item
                  </Button>
                </Box>
                <LinksEditor tile={t} language={language} fallback={fallback} disabled={disabled} onChange={(links) => set(i, { links })} />
              </Stack>
            )}
          </Card>
        );
      })}
      <Box>
        <Button startIcon={<AddOutlined />} disabled={disabled || tiles.length >= WELCOME_LIMITS.tiles} onClick={(e) => setMenu(e.currentTarget)}>Add tile</Button>
        <Menu anchorEl={menu} open={!!menu} onClose={() => setMenu(null)}>
          {(Object.keys(KIND_LABELS) as WelcomeTileKind[]).map((k) => <MenuItem key={k} onClick={() => add(k)}>{KIND_LABELS[k]}</MenuItem>)}
        </Menu>
      </Box>
    </Stack>
  );
}

/** QR codes on the tile's page: the guest scans one and the address opens on their phone. */
function LinksEditor({ tile, language, fallback, disabled, onChange }: { tile: WelcomeTile; language: string; fallback: string; disabled: boolean; onChange: (links: WelcomeTile['links']) => void }) {
  const links = tile.links ?? [];
  const set = (n: number, patch: Partial<WelcomeTile['links'][number]>) => onChange(links.map((x, m) => (m === n ? { ...x, ...patch } : x)));
  return (
    <Box>
      <Typography variant="subtitle2">QR codes</Typography>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
        Up to {WELCOME_LIMITS.tileLinks} codes on this page, e.g. "Book a table" or "Full menu". Guests scan them with their phone camera. Switch one off to hide it on the TVs.
      </Typography>
      <Stack spacing={1.5}>
        {links.map((link, n) => {
          const badUrl = link.url.trim() !== '' && !isLinkUrl(link.url);
          return (
            <Stack key={link.id} direction={{ xs: 'column', sm: 'row' }} spacing={1} sx={{ alignItems: { sm: 'flex-start' } }}>
              <Switch size="small" checked={link.enabled} disabled={disabled} onChange={(e) => set(n, { enabled: e.target.checked })} sx={{ mt: { sm: 0.5 } }} slotProps={{ input: { 'aria-label': `Show QR code ${n + 1} on the TVs` } }} />
              <TranslationField size="small" label="Label" value={link.label} language={language} fallback={fallback} maxLength={WELCOME_LIMITS.title} disabled={disabled} sx={{ flex: 2 }} helperText="" placeholder="e.g. Book a table"
                onChange={(label) => set(n, { label })} />
              <TextField size="small" label="Web address" value={link.url} disabled={disabled} sx={{ flex: 3 }} placeholder="https://" error={badUrl} helperText={badUrl ? 'Use a web address starting with https://' : ' '}
                slotProps={{ htmlInput: { maxLength: WELCOME_LIMITS.url, inputMode: 'url' } }} onChange={(e) => set(n, { url: e.target.value })} />
              <IconButton size="small" aria-label={`Remove QR code ${n + 1}`} disabled={disabled} onClick={() => onChange(links.filter((_x, m) => m !== n))}><DeleteOutline fontSize="small" /></IconButton>
            </Stack>
          );
        })}
      </Stack>
      <Button size="small" startIcon={<AddOutlined />} disabled={disabled || links.length >= WELCOME_LIMITS.tileLinks} onClick={() => onChange([...links, { id: newId(), enabled: true, label: {}, url: '' }])} sx={{ mt: 1 }}>
        Add QR code
      </Button>
    </Box>
  );
}
