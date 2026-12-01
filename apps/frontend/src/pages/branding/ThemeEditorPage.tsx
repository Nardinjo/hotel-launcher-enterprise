import { useEffect, useMemo, useRef, useState } from 'react';
import { Link as RouterLink, useNavigate, useParams } from 'react-router-dom';
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  CardHeader,
  Dialog,
  DialogActions,
  DialogContent,
  DialogContentText,
  DialogTitle,
  FormControlLabel,
  Link,
  MenuItem,
  Slider,
  Stack,
  Switch,
  Tab,
  Tabs,
  TextField,
  ToggleButton,
  ToggleButtonGroup,
  Typography,
} from '@mui/material';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import {
  HEX_COLOR_PATTERN,
  OVERLAY_MAX_PERCENT,
  SLIDESHOW_MAX_SECONDS,
  SLIDESHOW_MIN_SECONDS,
  type Theme,
  type ThemeFont,
  type ThemeSettings,
} from '@hle/shared';
import { errorMessage } from '../../api/client';
import { ColorField } from '../../components/ColorField';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { QueryState } from '../../components/QueryState';
import { TvPreview } from '../../components/fleet/TvPreview';
import { useAuth } from '../../context/AuthContext';
import { useHotel, useHotelOptions, useRoomList } from '../../hooks/fleetQueries';
import { useTheme, useThemeMutations } from '../../hooks/themeQueries';
import { ThemeHistory } from './ThemeHistory';
import { ThemeHotels } from './ThemeHotels';
import { ThemeStatusChip } from './themeStatus';
import { WallpaperList } from './WallpaperList';

const FONTS: { value: ThemeFont; label: string }[] = [
  { value: 'sans', label: 'Sans serif' },
  { value: 'light', label: 'Sans serif, light' },
  { value: 'condensed', label: 'Condensed' },
  { value: 'serif', label: 'Serif' },
];
const SLIDESHOW = [0, 10, 30, 60, 300, 900];
const slideshowLabel = (s: number) => (s === 0 ? 'Show only the first' : s < 60 ? `Every ${s} seconds` : `Every ${s / 60} minute${s === 60 ? '' : 's'}`);

interface Form {
  name: string;
  description: string;
  draft: ThemeSettings;
}
const toForm = (t: Theme): Form => ({ name: t.name, description: t.description, draft: t.draft });

/** Hotel shown in the preview: the first one using the theme, else any the user can see. */
function PreviewPanel({ theme, settings }: { theme: Theme; settings: ThemeSettings }) {
  const hotels = useHotelOptions();
  const [hotelId, setHotelId] = useState('');
  const fallback = theme.hotels[0]?.id ?? hotels.data?.data[0]?.id ?? '';
  const chosen = hotelId || fallback;
  const hotel = useHotel(chosen, !!chosen).data ?? null;
  const room = useRoomList(chosen, { page: 1, pageSize: 1, sort: 'number', order: 'asc' }, !!chosen).data?.data[0] ?? null;
  return (
    <Stack spacing={1.5}>
      <TvPreview settings={settings} mediaPath={theme.mediaPath} hotel={hotel} roomNumber={room?.number ?? null} />
      <TextField select size="small" label="Preview with hotel" value={chosen} onChange={(e) => setHotelId(e.target.value)} disabled={!hotels.data?.data.length}>
        {(hotels.data?.data ?? []).map((h) => <MenuItem key={h.id} value={h.id}>{h.name}</MenuItem>)}
        {!hotels.data?.data.length && <MenuItem value="">No hotels</MenuItem>}
      </TextField>
      <Typography variant="caption" color="text.secondary">Shows the hotel's own logo, welcome message and Wi-Fi, with its first room. Each TV shows its own room and checked-in guest.</Typography>
    </Stack>
  );
}

function DesignForm({ form, set, theme, editable, onUpload, uploading }: {
  form: Form;
  set: (patch: Partial<Form> | ((f: Form) => Form)) => void;
  theme: Theme;
  editable: boolean;
  onUpload: (file: File) => Promise<void>;
  uploading: boolean;
}) {
  const d = form.draft;
  const setDraft = <K extends keyof ThemeSettings>(k: K, v: ThemeSettings[K]) => set((f) => ({ ...f, draft: { ...f.draft, [k]: v } }));
  const switches: [keyof ThemeSettings, string][] = [['showClock', 'Clock and date'], ['showRoomNumber', 'Room number'], ['showWifi', 'Guest Wi-Fi'], ['showCheckout', 'Check-out time']];
  return (
    <Stack spacing={2}>
      <Card>
        <CardHeader title="Details" />
        <CardContent sx={{ pt: 0 }}>
          <Stack spacing={2}>
            <TextField label="Name" value={form.name} onChange={(e) => set({ name: e.target.value })} disabled={!editable} required error={!form.name.trim()} slotProps={{ htmlInput: { maxLength: 120 } }} />
            <TextField label="Description" value={form.description} onChange={(e) => set({ description: e.target.value })} disabled={!editable} multiline minRows={2} slotProps={{ htmlInput: { maxLength: 500 } }} />
          </Stack>
        </CardContent>
      </Card>
      <Card>
        <CardHeader title="Wallpapers" />
        <CardContent sx={{ pt: 0 }}>
          <Stack spacing={2}>
            <WallpaperList files={d.wallpapers} mediaPath={theme.mediaPath} disabled={!editable} uploading={uploading} onUpload={onUpload} onChange={(files) => setDraft('wallpapers', files)} />
            {d.wallpapers.length > 1 && (
              <TextField select label="Slideshow" value={d.slideshowSeconds} onChange={(e) => setDraft('slideshowSeconds', Number(e.target.value))} disabled={!editable}>
                {[...new Set([...SLIDESHOW, d.slideshowSeconds])].sort((a, b) => a - b).map((s) => <MenuItem key={s} value={s}>{slideshowLabel(s)}</MenuItem>)}
              </TextField>
            )}
            {d.wallpapers.length > 0 && (
              <Box>
                <Typography variant="body2" id="overlay-label">Darken wallpaper for readable text: {d.overlayPercent}%</Typography>
                <Slider value={d.overlayPercent} onChange={(_e, v) => setDraft('overlayPercent', v as number)} min={0} max={OVERLAY_MAX_PERCENT} step={5} disabled={!editable} aria-labelledby="overlay-label" />
              </Box>
            )}
          </Stack>
        </CardContent>
      </Card>
      <Card>
        <CardHeader title="Colours and text" />
        <CardContent sx={{ pt: 0 }}>
          <Stack spacing={2}>
            <ColorField label="Background" value={d.backgroundColor} onChange={(v) => setDraft('backgroundColor', v)} disabled={!editable} helperText="Behind the wallpaper, and on its own when there is none" />
            <ColorField label="Text" value={d.textColor} onChange={(v) => setDraft('textColor', v)} disabled={!editable} />
            <FormControlLabel
              control={<Switch checked={d.accentColor === null} onChange={(e) => setDraft('accentColor', e.target.checked ? null : '#2563EB')} disabled={!editable} />}
              label="Use each hotel's own accent colour"
            />
            {d.accentColor !== null && <ColorField label="Accent" value={d.accentColor} onChange={(v) => setDraft('accentColor', v)} disabled={!editable} helperText="Room number and the bar at the top of the screen" />}
            <TextField select label="Font" value={d.font} onChange={(e) => setDraft('font', e.target.value as ThemeFont)} disabled={!editable}>
              {FONTS.map((f) => <MenuItem key={f.value} value={f.value}>{f.label}</MenuItem>)}
            </TextField>
          </Stack>
        </CardContent>
      </Card>
      <Card>
        <CardHeader title="Layout" />
        <CardContent sx={{ pt: 0 }}>
          <Stack spacing={2}>
            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
              <Box>
                <Typography variant="body2" sx={{ mb: 0.5 }}>Home screen</Typography>
                <ToggleButtonGroup exclusive size="small" value={d.layout} onChange={(_e, v: ThemeSettings['layout'] | null) => v && setDraft('layout', v)} disabled={!editable} aria-label="Home screen layout">
                  <ToggleButton value="left">Text left</ToggleButton>
                  <ToggleButton value="center">Text centred</ToggleButton>
                  <ToggleButton value="photo_tiles">Photo tiles</ToggleButton>
                  <ToggleButton value="full_photo">Full photo</ToggleButton>
                </ToggleButtonGroup>
                {d.layout === 'photo_tiles' && (
                  <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.5, maxWidth: 360 }}>
                    Large photo cards for the guest menu. Each card shows its tile's photo, whole.
                  </Typography>
                )}
                {d.layout === 'full_photo' && (
                  <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.5, maxWidth: 360 }}>
                    The photo fills the screen, with the guest menu as a slim list of names on the left. The photo changes to each item's own photo as guests move through the list.
                  </Typography>
                )}
              </Box>
              <Box>
                <Typography variant="body2" sx={{ mb: 0.5 }}>Clock</Typography>
                <ToggleButtonGroup exclusive size="small" value={d.clockFormat} onChange={(_e, v: ThemeSettings['clockFormat'] | null) => v && setDraft('clockFormat', v)} disabled={!editable} aria-label="Clock format">
                  <ToggleButton value="24h">24-hour</ToggleButton>
                  <ToggleButton value="12h">12-hour</ToggleButton>
                </ToggleButtonGroup>
              </Box>
            </Stack>
            <Box>
              <Typography variant="body2" sx={{ mb: 0.5 }}>Show on screen</Typography>
              <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' } }}>
                {switches.map(([k, label]) => (
                  <FormControlLabel key={k} control={<Switch checked={d[k] as boolean} onChange={(e) => setDraft(k, e.target.checked as never)} disabled={!editable} />} label={label} />
                ))}
              </Box>
            </Box>
          </Stack>
        </CardContent>
      </Card>
    </Stack>
  );
}

const valid = (f: Form) =>
  !!f.name.trim() &&
  HEX_COLOR_PATTERN.test(f.draft.backgroundColor) &&
  HEX_COLOR_PATTERN.test(f.draft.textColor) &&
  (f.draft.accentColor === null || HEX_COLOR_PATTERN.test(f.draft.accentColor)) &&
  (f.draft.slideshowSeconds === 0 || (f.draft.slideshowSeconds >= SLIDESHOW_MIN_SECONDS && f.draft.slideshowSeconds <= SLIDESHOW_MAX_SECONDS));

type EditorTab = 'design' | 'hotels' | 'history';

export function ThemeEditorPage() {
  const { themeId = '' } = useParams();
  const navigate = useNavigate();
  const { can } = useAuth();
  const query = useTheme(themeId);
  const m = useThemeMutations();
  const theme = query.data;
  const savedKey = theme ? JSON.stringify(toForm(theme)) : '';
  const saved = useMemo(() => (savedKey ? (JSON.parse(savedKey) as Form) : null), [savedKey]);
  const [form, setForm] = useState<Form | null>(null);
  const [tab, setTab] = useState<EditorTab>('design');
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [publishing, setPublishing] = useState(false);
  const [note, setNote] = useState('');
  const [confirm, setConfirm] = useState<'discard' | 'delete' | null>(null);
  const [view, setView] = useState<'draft' | 'live'>('draft');

  // Take the server's copy when it changes, keeping edits only when there were none to lose.
  const previous = useRef<Form | null>(null);
  useEffect(() => {
    if (!saved) return;
    const before = previous.current;
    previous.current = saved;
    setForm((f) => (f === null || (before && JSON.stringify(f) === JSON.stringify(before)) ? saved : f));
  }, [saved]);
  const reset = (t: Theme) => setForm(toForm(t));

  const editable = can('branding.manage');
  const dirty = !!form && !!saved && JSON.stringify(form) !== JSON.stringify(saved);
  const run = async (fn: () => Promise<Theme | void>, ok: string) => {
    setMessage(null);
    try {
      const t = await fn();
      if (t) reset(t);
      setMessage({ ok: true, text: ok });
    } catch (err) {
      setMessage({ ok: false, text: errorMessage(err) });
    }
  };
  const save = () => run(() => m.update.mutateAsync({ id: themeId, body: { name: form!.name.trim(), description: form!.description.trim(), draft: form!.draft } }), 'Draft saved. TVs keep showing the live version until you publish.');
  const upload = async (file: File) => {
    try {
      const t = await m.uploadWallpaper.mutateAsync({ id: themeId, file });
      // Keep other unsaved edits; add the new wallpaper to them.
      const added = t.draft.wallpapers.filter((w) => !(saved?.draft.wallpapers ?? []).includes(w));
      setForm((f) => (f ? { ...f, draft: { ...f.draft, wallpapers: [...f.draft.wallpapers, ...added.filter((w) => !f.draft.wallpapers.includes(w))] } } : toForm(t)));
    } catch (err) {
      throw new Error(errorMessage(err));
    }
  };

  return (
    <QueryState isLoading={query.isLoading} error={query.error} onRetry={() => void query.refetch()}>
      {theme && form && (
        <>
          <Link component={RouterLink} to="/branding" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.5, mb: 1 }}><ArrowBackIcon fontSize="small" /> Branding</Link>
          <Stack direction={{ xs: 'column', md: 'row' }} spacing={2} sx={{ mb: 2, alignItems: { md: 'flex-end' }, justifyContent: 'space-between' }}>
            <Box>
              <Typography variant="h5" component="h1">{theme.name}</Typography>
              <Box sx={{ mt: 0.75 }}><ThemeStatusChip theme={theme} /></Box>
            </Box>
            <Stack direction="row" spacing={1} useFlexGap sx={{ flexWrap: 'wrap' }}>
              {editable && dirty && <Button onClick={() => reset(theme)}>Undo edits</Button>}
              {editable && <Button variant="outlined" disabled={!dirty || !valid(form)} loading={m.update.isPending} onClick={() => void save()}>Save draft</Button>}
              {editable && !dirty && theme.published && theme.hasUnpublishedChanges && <Button color="inherit" onClick={() => setConfirm('discard')}>Discard draft</Button>}
              {can('branding.publish') && (
                <Button variant="contained" disabled={dirty || !theme.hasUnpublishedChanges} onClick={() => { setNote(''); setPublishing(true); }}>
                  Publish
                </Button>
              )}
            </Stack>
          </Stack>
          {dirty && <Alert severity="info" sx={{ mb: 2 }}>You have unsaved edits. Save the draft before publishing.</Alert>}
          {message && <Alert severity={message.ok ? 'success' : 'error'} onClose={() => setMessage(null)} sx={{ mb: 2 }}>{message.text}</Alert>}
          <Tabs value={tab} onChange={(_e, v: EditorTab) => setTab(v)} sx={{ mb: 2, borderBottom: 1, borderColor: 'divider' }}>
            <Tab value="design" label="Design" />
            <Tab value="hotels" label={`Hotels (${theme.hotels.length})`} />
            <Tab value="history" label="Versions" />
          </Tabs>
          {tab === 'design' && (
            <Box sx={{ display: 'grid', gap: 3, gridTemplateColumns: { xs: '1fr', lg: 'minmax(0, 5fr) minmax(0, 6fr)' }, alignItems: 'start' }}>
              <DesignForm form={form} set={(p) => setForm((f) => (typeof p === 'function' ? p(f!) : { ...f!, ...p }))} theme={theme} editable={editable} onUpload={upload} uploading={m.uploadWallpaper.isPending} />
              <Box sx={{ position: { lg: 'sticky' }, top: { lg: 88 } }}>
                <Card>
                  <CardHeader
                    title="Preview"
                    action={theme.published && (
                      <ToggleButtonGroup exclusive size="small" value={view} onChange={(_e, v: 'draft' | 'live' | null) => v && setView(v)} aria-label="Preview version">
                        <ToggleButton value="draft">Draft</ToggleButton>
                        <ToggleButton value="live">Live</ToggleButton>
                      </ToggleButtonGroup>
                    )}
                  />
                  <CardContent sx={{ pt: 0 }}>
                    <PreviewPanel theme={theme} settings={view === 'live' && theme.published ? theme.published : form.draft} />
                  </CardContent>
                </Card>
                {editable && (
                  <Button color="error" sx={{ mt: 2 }} onClick={() => setConfirm('delete')}>Delete theme</Button>
                )}
              </Box>
            </Box>
          )}
          {tab === 'hotels' && <ThemeHotels theme={theme} />}
          {tab === 'history' && <ThemeHistory theme={theme} />}

          <Dialog open={publishing} onClose={m.publish.isPending ? undefined : () => setPublishing(false)} maxWidth="xs" fullWidth>
            <DialogTitle>Publish {theme.name}?</DialogTitle>
            <DialogContent>
              <DialogContentText sx={{ mb: 2 }}>
                {theme.hotels.length
                  ? `Every TV in ${theme.hotels.map((h) => h.name).join(', ')} switches to this version within seconds. You can roll back from Versions.`
                  : 'No hotel uses this theme yet. Assign hotels on the Hotels tab after publishing.'}
              </DialogContentText>
              <TextField label="What changed (optional)" value={note} onChange={(e) => setNote(e.target.value)} fullWidth slotProps={{ htmlInput: { maxLength: 500 } }} />
            </DialogContent>
            <DialogActions>
              <Button onClick={() => setPublishing(false)} disabled={m.publish.isPending}>Cancel</Button>
              <Button variant="contained" loading={m.publish.isPending} onClick={() => void run(() => m.publish.mutateAsync({ id: theme.id, note: note.trim() }), 'Published. TVs are switching to the new version.').then(() => setPublishing(false))}>
                Publish
              </Button>
            </DialogActions>
          </Dialog>
          <ConfirmDialog
            open={confirm === 'discard'}
            title="Discard the draft?"
            message={`Your unpublished changes are lost and the draft goes back to live version ${theme.publishedVersion ?? ''}.`}
            confirmLabel="Discard"
            destructive
            onConfirm={async () => reset(await m.discard.mutateAsync(theme.id))}
            onClose={() => setConfirm(null)}
          />
          <ConfirmDialog
            open={confirm === 'delete'}
            title={`Delete ${theme.name}?`}
            message="The theme, its versions and its wallpapers are deleted. Hotels must use another theme first."
            confirmLabel="Delete"
            destructive
            onConfirm={async () => { await m.remove.mutateAsync(theme.id); void navigate('/branding'); }}
            onClose={() => setConfirm(null)}
          />
        </>
      )}
    </QueryState>
  );
}
