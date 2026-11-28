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
  Link,
  MenuItem,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import DeleteOutlined from '@mui/icons-material/DeleteOutlined';
import UploadFileOutlined from '@mui/icons-material/UploadFileOutlined';
import { Link as RouterLink } from 'react-router-dom';
import { DEFAULT_THEME_SETTINGS, GUEST_LANGUAGES, type Hotel } from '@hle/shared';
import { IMAGE_TYPES } from '../../utils/images';
import { languageName } from '../../utils/languages';
import { errorMessage } from '../../api/client';
import { ColorField } from '../../components/ColorField';
import { PasswordField } from '../../components/PasswordField';
import { TvPreview } from '../../components/fleet/TvPreview';
import { useAuth } from '../../context/AuthContext';
import { useTheme } from '../../hooks/themeQueries';
import { useHotelMutations } from '../../hooks/fleetQueries';
import { HotelAppsCard } from './HotelAppsCard';

const LOGO_MAX_BYTES = 5 * 1024 * 1024;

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

export function GuestExperienceTab({ hotel, canEdit }: { hotel: Hotel; canEdit: boolean }) {
  const { update, uploadLogo, removeLogo } = useHotelMutations();
  const { can } = useAuth();
  const theme = useTheme(hotel.themeId ?? '', !!hotel.themeId && can('branding.read')).data;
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
    if (!IMAGE_TYPES.includes(file.type)) return setLogoError('Use a PNG, JPEG or WebP image.');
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
              <TvPreview settings={theme?.published ?? DEFAULT_THEME_SETTINGS} mediaPath={theme?.mediaPath ?? ''} hotel={{ ...hotel, ...form }} roomNumber={null} />
              <Typography variant="body2" color="text.secondary">
                {hotel.themeName ? <>Wallpaper, colours and layout come from the <strong>{hotel.themeName}</strong> theme. </> : 'TVs use the built-in look. '}
                {can('branding.read') && <Link component={RouterLink} to={hotel.themeId ? `/branding/${hotel.themeId}` : '/branding'}>{hotel.themeId ? 'Open theme' : 'Choose a theme under Branding'}</Link>}
              </Typography>
              <ColorField
                label="Accent colour"
                value={form.accentColor}
                disabled={!canEdit}
                onChange={(v) => set('accentColor', v)}
                helperText={theme?.published?.accentColor ? `The ${theme.name} theme sets its own accent colour, so this one is not shown on TVs` : 'Room number and highlights on the TV'}
              />
              <Box>
                <Typography variant="subtitle2" sx={{ mb: 1 }}>Logo</Typography>
                <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>
                  PNG with a transparent background works best on the dark TV screen. Up to 5 MB; it is resized to fit 1200 × 600.
                </Typography>
                {logoError && <Alert severity="error" sx={{ mb: 1.5 }}>{logoError}</Alert>}
                {canEdit && (
                  <Stack direction="row" spacing={1}>
                    <input ref={fileInput} type="file" accept={IMAGE_TYPES.join(',')} hidden onChange={(e) => void onLogo(e.target.files?.[0])} aria-label="Logo file" />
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
        <Card>
          <CardHeader title="Live TV" />
          <CardContent sx={{ pt: 0 }}>
            <Typography variant="body2" color="text.secondary">
              {hotel.lineupName ? <>Guests watch the channels of the <strong>{hotel.lineupName}</strong> lineup. </> : 'No channel lineup, so TVs offer no live TV. '}
              {can('iptv.read') && <Link component={RouterLink} to={hotel.lineupId ? `/iptv/${hotel.lineupId}` : '/iptv'}>{hotel.lineupId ? 'Open lineup' : 'Choose one under TV channels'}</Link>}
            </Typography>
          </CardContent>
        </Card>
        {can('apps.read') && <HotelAppsCard hotelId={hotel.id} canEdit={canEdit && can('apps.manage')} />}
      </Stack>
    </Box>
  );
}
