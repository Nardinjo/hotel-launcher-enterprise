import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  Autocomplete,
  Box,
  Button,
  Card,
  CardContent,
  CardHeader,
  Chip,
  MenuItem,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import DeleteOutlined from '@mui/icons-material/DeleteOutlined';
import UploadFileOutlined from '@mui/icons-material/UploadFileOutlined';
import WifiIcon from '@mui/icons-material/Wifi';
import { GUEST_LANGUAGES, type Hotel } from '@hle/shared';
import { errorMessage } from '../../api/client';
import { PasswordField } from '../../components/PasswordField';
import { useHotelMutations } from '../../hooks/fleetQueries';

const LOGO_TYPES = ['image/png', 'image/jpeg', 'image/webp'];
const LOGO_MAX_BYTES = 5 * 1024 * 1024;
const languageName = (code: string) => GUEST_LANGUAGES[code] ?? code;

interface FormState {
  defaultLanguage: string;
  guestLanguages: string[];
  welcomeMessages: Record<string, string>;
  checkInTime: string;
  checkOutTime: string;
  wifiSsid: string;
  wifiPassword: string;
  accentColor: string;
}

const fromHotel = (h: Hotel): FormState => ({
  defaultLanguage: h.defaultLanguage,
  guestLanguages: h.guestLanguages,
  welcomeMessages: h.welcomeMessages,
  checkInTime: h.checkInTime,
  checkOutTime: h.checkOutTime,
  wifiSsid: h.wifiSsid,
  wifiPassword: h.wifiPassword,
  accentColor: h.accentColor,
});

/** Approximation of the TV home screen so staff can see what guests will see. */
function TvPreview({ hotel, form }: { hotel: Hotel; form: FormState }) {
  const welcome = form.welcomeMessages[form.defaultLanguage] || `Welcome to ${hotel.name}`;
  return (
    <Box
      aria-label="TV home screen preview"
      sx={{
        aspectRatio: '16 / 9',
        borderRadius: 2,
        bgcolor: '#0B1220',
        color: '#E2E8F0',
        p: 2.5,
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'space-between',
        borderTop: `4px solid ${form.accentColor}`,
        overflow: 'hidden',
      }}
    >
      <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
        {hotel.logoUrl ? (
          <Box component="img" src={hotel.logoUrl} alt="" sx={{ maxHeight: 40, maxWidth: '45%', objectFit: 'contain' }} />
        ) : (
          <Typography sx={{ fontWeight: 700 }}>{hotel.name}</Typography>
        )}
        <Typography sx={{ fontSize: 22, fontWeight: 300, fontVariantNumeric: 'tabular-nums' }}>20:30</Typography>
      </Stack>
      <Box>
        <Typography sx={{ fontSize: 13, color: form.accentColor, fontWeight: 600 }}>Room 101</Typography>
        <Typography sx={{ fontSize: 20, fontWeight: 700, lineHeight: 1.2 }} dir="auto">{welcome}</Typography>
      </Box>
      <Stack direction="row" spacing={2} sx={{ fontSize: 11, color: '#94A3B8' }}>
        {form.wifiSsid && (
          <Stack direction="row" spacing={0.5} sx={{ alignItems: 'center' }}>
            <WifiIcon sx={{ fontSize: 14 }} />
            <span>{form.wifiSsid}{form.wifiPassword ? ` · ${form.wifiPassword}` : ''}</span>
          </Stack>
        )}
        <span>Check-out {form.checkOutTime}</span>
      </Stack>
    </Box>
  );
}

export function GuestExperienceTab({ hotel, canEdit }: { hotel: Hotel; canEdit: boolean }) {
  const { update, uploadLogo, removeLogo } = useHotelMutations();
  // Keyed by content, so a refetch caused by something else (a logo upload, a TV coming online)
  // does not throw away edits in progress.
  const initialKey = JSON.stringify(fromHotel(hotel));
  const initial = useMemo<FormState>(() => JSON.parse(initialKey) as FormState, [initialKey]);
  const [form, setForm] = useState<FormState>(initial);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [logoError, setLogoError] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  useEffect(() => setForm(initial), [initial]);

  const set = <K extends keyof FormState>(k: K, v: FormState[K]) => {
    setSaved(false);
    setForm((f) => ({ ...f, [k]: v }));
  };
  const dirty = JSON.stringify(form) !== JSON.stringify(initial);
  const offered = [form.defaultLanguage, ...form.guestLanguages.filter((l) => l !== form.defaultLanguage)];

  const save = async () => {
    setError(null);
    const welcomeMessages = Object.fromEntries(Object.entries(form.welcomeMessages).filter(([l, t]) => offered.includes(l) && t.trim()));
    try {
      await update.mutateAsync({ id: hotel.id, body: { ...form, guestLanguages: offered, welcomeMessages } });
      setSaved(true);
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  const onLogo = async (file: File | undefined) => {
    if (fileInput.current) fileInput.current.value = '';
    if (!file) return;
    setLogoError(null);
    if (!LOGO_TYPES.includes(file.type)) return setLogoError('Use a PNG, JPEG or WebP image.');
    if (file.size > LOGO_MAX_BYTES) return setLogoError('The image is larger than 5 MB.');
    try {
      await uploadLogo.mutateAsync({ id: hotel.id, file });
    } catch (err) {
      setLogoError(errorMessage(err));
    }
  };

  return (
    <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr', lg: '3fr 2fr' }, alignItems: 'start' }}>
      <Stack spacing={2}>
        <Card>
          <CardHeader title="Languages and welcome" subheader="Guests can switch between these languages on the TV." />
          <CardContent sx={{ pt: 0 }}>
            <Stack spacing={2}>
              <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr', sm: '1fr 2fr' } }}>
                <TextField select label="Default language" value={form.defaultLanguage} disabled={!canEdit} onChange={(e) => set('defaultLanguage', e.target.value)}>
                  {Object.keys(GUEST_LANGUAGES).map((code) => <MenuItem key={code} value={code}>{languageName(code)}</MenuItem>)}
                  {!GUEST_LANGUAGES[form.defaultLanguage] && <MenuItem value={form.defaultLanguage}>{form.defaultLanguage}</MenuItem>}
                </TextField>
                <Autocomplete
                  multiple
                  disableCloseOnSelect
                  disabled={!canEdit}
                  options={Object.keys(GUEST_LANGUAGES).filter((c) => c !== form.defaultLanguage)}
                  getOptionLabel={languageName}
                  value={form.guestLanguages.filter((l) => l !== form.defaultLanguage)}
                  onChange={(_e, v) => set('guestLanguages', v)}
                  renderValue={(value, getItemProps) => value.map((c, index) => <Chip size="small" label={languageName(c)} {...getItemProps({ index })} key={c} />)}
                  renderInput={(p) => <TextField {...p} label="More languages" />}
                />
              </Box>
              {offered.map((lang) => (
                <TextField
                  key={lang}
                  label={`Welcome message · ${languageName(lang)}`}
                  placeholder={`Welcome to ${hotel.name}`}
                  value={form.welcomeMessages[lang] ?? ''}
                  disabled={!canEdit}
                  onChange={(e) => set('welcomeMessages', { ...form.welcomeMessages, [lang]: e.target.value })}
                  multiline
                  minRows={2}
                  slotProps={{ htmlInput: { maxLength: 500, dir: 'auto', lang } }}
                />
              ))}
            </Stack>
          </CardContent>
        </Card>
        <Card>
          <CardHeader title="Stay and Wi-Fi" subheader="Shown on the TV home screen." />
          <CardContent sx={{ pt: 0 }}>
            <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' } }}>
              <TextField label="Check-in from" type="time" value={form.checkInTime} disabled={!canEdit} onChange={(e) => set('checkInTime', e.target.value)} />
              <TextField label="Check-out by" type="time" value={form.checkOutTime} disabled={!canEdit} onChange={(e) => set('checkOutTime', e.target.value)} />
              <TextField label="Guest Wi-Fi name" value={form.wifiSsid} disabled={!canEdit} onChange={(e) => set('wifiSsid', e.target.value)} slotProps={{ htmlInput: { maxLength: 32 } }} />
              <PasswordField label="Guest Wi-Fi password" value={form.wifiPassword} disabled={!canEdit} onChange={(e) => set('wifiPassword', e.target.value)} autoComplete="off" slotProps={{ htmlInput: { maxLength: 63 } }} />
            </Box>
          </CardContent>
        </Card>
        {canEdit && (
          <Stack direction="row" spacing={2} sx={{ alignItems: 'center' }}>
            <Button variant="contained" onClick={() => void save()} disabled={!dirty} loading={update.isPending}>Save changes</Button>
            <Button onClick={() => setForm(initial)} disabled={!dirty || update.isPending}>Discard</Button>
            {saved && !dirty && <Typography variant="body2" color="text.secondary">Saved. TVs update within seconds.</Typography>}
          </Stack>
        )}
        {error && <Alert severity="error">{error}</Alert>}
      </Stack>
      <Stack spacing={2}>
        <Card>
          <CardHeader title="Look" />
          <CardContent sx={{ pt: 0 }}>
            <Stack spacing={2}>
              <TvPreview hotel={hotel} form={form} />
              <Stack direction="row" spacing={2} sx={{ alignItems: 'center' }}>
                <Box
                  component="input"
                  type="color"
                  value={form.accentColor}
                  disabled={!canEdit}
                  onChange={(e: React.ChangeEvent<HTMLInputElement>) => set('accentColor', e.target.value.toUpperCase())}
                  aria-label="Pick accent colour"
                  sx={{ width: 48, height: 40, p: 0, border: 0, bgcolor: 'transparent', cursor: canEdit ? 'pointer' : 'default' }}
                />
                <TextField
                  label="Accent colour"
                  value={form.accentColor}
                  disabled={!canEdit}
                  onChange={(e) => set('accentColor', e.target.value)}
                  error={!/^#[0-9A-Fa-f]{6}$/.test(form.accentColor)}
                  sx={{ flex: 1 }}
                />
              </Stack>
              <Box>
                <Typography variant="subtitle2" sx={{ mb: 1 }}>Logo</Typography>
                <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>
                  PNG with a transparent background works best on the dark TV screen. Up to 5 MB; it is resized to fit 1200 × 600.
                </Typography>
                {logoError && <Alert severity="error" sx={{ mb: 1.5 }}>{logoError}</Alert>}
                {canEdit && (
                  <Stack direction="row" spacing={1}>
                    <input ref={fileInput} type="file" accept={LOGO_TYPES.join(',')} hidden onChange={(e) => void onLogo(e.target.files?.[0])} aria-label="Logo file" />
                    <Button variant="outlined" startIcon={<UploadFileOutlined />} onClick={() => fileInput.current?.click()} loading={uploadLogo.isPending}>
                      {hotel.logoUrl ? 'Replace logo' : 'Upload logo'}
                    </Button>
                    {hotel.logoUrl && (
                      <Button color="error" startIcon={<DeleteOutlined />} onClick={() => void removeLogo.mutateAsync(hotel.id).catch((err: unknown) => setLogoError(errorMessage(err)))} loading={removeLogo.isPending}>
                        Remove
                      </Button>
                    )}
                  </Stack>
                )}
              </Box>
            </Stack>
          </CardContent>
        </Card>
      </Stack>
    </Box>
  );
}
