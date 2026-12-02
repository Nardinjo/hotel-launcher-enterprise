import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link as RouterLink } from 'react-router-dom';
import {
  Alert,
  Autocomplete,
  Box,
  Button,
  Card,
  CardContent,
  CardHeader,
  FormControlLabel,
  Link,
  MenuItem,
  Slider,
  Stack,
  Switch,
  TextField,
  ToggleButton,
  ToggleButtonGroup,
  Typography,
} from '@mui/material';
import {
  ALARM_LIMITS,
  DEFAULT_THEME_SETTINGS,
  MEALS,
  WELCOME_LIMITS,
  translate,
  type GeocodeResult,
  type Hotel,
  type IntroMode,
  type Meal,
  type MediaAsset,
  type Translations,
  type WelcomeAssetRef,
  type WelcomeScreenSettings,
} from '@hle/shared';
import { errorMessage } from '../../api/client';
import { PasswordField } from '../../components/PasswordField';
import { QueryState } from '../../components/QueryState';
import { WelcomePreview } from '../../components/fleet/WelcomePreview';
import { useAuth } from '../../context/AuthContext';
import { useHotelMutations } from '../../hooks/fleetQueries';
import { useDebounce } from '../../hooks/useDebounce';
import { useTheme } from '../../hooks/themeQueries';
import { useGeocode, useWeather, useWelcomeMutation, useWelcomeScreen } from '../../hooks/welcomeQueries';
import { languageName } from '../../utils/languages';
import { MediaField, toRef } from './welcome/MediaField';
import { PromotionsEditor } from './welcome/PromotionsEditor';
import { SeasonsEditor } from './welcome/SeasonsEditor';
import { StreamingEditor } from './welcome/StreamingEditor';
import { TilesEditor } from './welcome/TilesEditor';
import { TranslationField } from './welcome/TranslationField';
import { WakeUpAlarmsCard } from './welcome/WakeUpAlarmsCard';
import { WebPageCard } from './welcome/WebPageCard';

/** The hotel's own guest settings the welcome screen shows, edited here too. */
interface HotelPart {
  welcomeMessages: Translations;
  wifiSsid: string;
  wifiPassword: string;
  checkOutTime: string;
}
const MEAL_NAMES: Record<Meal, string> = { breakfast: 'Breakfast', lunch: 'Lunch', dinner: 'Dinner' };

const hotelPart = (h: Hotel): HotelPart => ({ welcomeMessages: h.welcomeMessages, wifiSsid: h.wifiSsid, wifiPassword: h.wifiPassword, checkOutTime: h.checkOutTime });

function Section({ title, subheader, on, onToggle, disabled, children }: { title: string; subheader?: string; on?: boolean; onToggle?: (on: boolean) => void; disabled?: boolean; children?: ReactNode }) {
  return (
    <Card>
      <CardHeader
        title={title}
        subheader={subheader}
        slotProps={{ title: { variant: 'subtitle1', component: 'h2' } }}
        action={onToggle && <Switch checked={!!on} disabled={disabled} onChange={(e) => onToggle(e.target.checked)} slotProps={{ input: { 'aria-label': `Show ${title.toLowerCase()}` } }} />}
      />
      {children && (on === undefined || on) && <CardContent sx={{ pt: 0 }}>{children}</CardContent>}
    </Card>
  );
}

function LocationSearch({ disabled, onPick }: { disabled: boolean; onPick: (r: GeocodeResult) => void }) {
  const [input, setInput] = useState('');
  const q = useDebounce(input, 400);
  const results = useGeocode(q);
  return (
    <Autocomplete
      options={results.data ?? []}
      loading={results.isFetching}
      disabled={disabled}
      filterOptions={(x) => x}
      getOptionLabel={(o) => o.label}
      isOptionEqualToValue={(a, b) => a.label === b.label}
      inputValue={input}
      onInputChange={(_e, v) => setInput(v)}
      onChange={(_e, v) => v && onPick(v)}
      noOptionsText={results.error ? errorMessage(results.error) : q.length < 2 ? 'Type a city or town' : 'No places found'}
      renderInput={(p) => <TextField {...p} label="Find the hotel's town" placeholder="e.g. Tirana" />}
    />
  );
}

export function WelcomeScreenTab({ hotel, canEdit }: { hotel: Hotel; canEdit: boolean }) {
  const screen = useWelcomeScreen(hotel.id);
  const { can } = useAuth();
  const theme = useTheme(hotel.themeId ?? '', !!hotel.themeId && can('branding.read')).data;
  const saveWelcome = useWelcomeMutation(hotel.id);
  const { update: updateHotel } = useHotelMutations();

  // Keyed by content, so a refetch caused by something else does not throw away edits in progress.
  const initialKey = screen.data ? JSON.stringify({ s: screen.data.settings, h: hotelPart(hotel) }) : '';
  const initial = useMemo(() => (initialKey ? (JSON.parse(initialKey) as { s: WelcomeScreenSettings; h: HotelPart }) : null), [initialKey]);
  const [form, setForm] = useState<WelcomeScreenSettings | null>(null);
  const [own, setOwn] = useState<HotelPart>(hotelPart(hotel));
  const [assets, setAssets] = useState<Record<string, WelcomeAssetRef>>({});
  const [language, setLanguage] = useState(hotel.defaultLanguage);
  const [sampleGuest, setSampleGuest] = useState(true);
  /** 'returning', a seasonal welcome's id, or '' for the everyday welcome. */
  const [previewSpecial, setPreviewSpecial] = useState('');
  const [openTile, setOpenTile] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    if (!initial) return;
    setForm(initial.s);
    setOwn(initial.h);
  }, [initial]);
  useEffect(() => {
    if (screen.data) setAssets((a) => ({ ...a, ...screen.data.assets }));
  }, [screen.data]);

  const languages = hotel.guestLanguages.length ? hotel.guestLanguages : [hotel.defaultLanguage];
  const fallback = hotel.defaultLanguage;
  const weather = useWeather(form?.weather ?? { latitude: null, longitude: null, unit: 'celsius' }, !!form?.weather.enabled);

  if (!form || !initial) {
    return <QueryState isLoading={screen.isLoading} error={screen.error} onRetry={() => void screen.refetch()}>{null}</QueryState>;
  }

  const disabled = !canEdit;
  const s = form;
  const set = (patch: Partial<WelcomeScreenSettings>) => {
    setSaved(false);
    setForm((f) => (f ? { ...f, ...patch } : f));
  };
  const setOwnField = <K extends keyof HotelPart>(k: K, v: HotelPart[K]) => {
    setSaved(false);
    setOwn((o) => ({ ...o, [k]: v }));
  };
  const addAsset = (a: MediaAsset) => setAssets((m) => ({ ...m, [a.id]: toRef(a) }));
  const hotelDirty = JSON.stringify(own) !== JSON.stringify(initial.h);
  const dirty = hotelDirty || JSON.stringify(s) !== JSON.stringify(initial.s);

  const save = async () => {
    setError(null);
    try {
      if (hotelDirty) {
        const welcomeMessages = Object.fromEntries(Object.entries(own.welcomeMessages).filter(([l, t]) => languages.includes(l) && t.trim()));
        await updateHotel.mutateAsync({ id: hotel.id, body: { ...own, welcomeMessages } });
      }
      await saveWelcome.mutateAsync(s);
      setSaved(true);
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  const previewHotel: Hotel = { ...hotel, ...own };
  const introKinds: { value: IntroMode; label: string }[] = [
    { value: 'none', label: 'Nothing' },
    { value: 'video', label: 'Video first' },
    { value: 'music', label: 'Background music' },
  ];

  return (
    <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr', lg: '1fr 1fr' }, alignItems: 'start' }}>
      <Stack spacing={2}>
        <Card>
          <CardContent>
            <Stack spacing={2}>
              <FormControlLabel
                control={<Switch checked={s.enabled} disabled={disabled} onChange={(e) => set({ enabled: e.target.checked })} />}
                label={<Typography sx={{ fontWeight: 500 }}>Show the welcome screen on this hotel's TVs</Typography>}
              />
              <TextField select label="When" value={s.showOn} disabled={disabled} onChange={(e) => set({ showOn: e.target.value as WelcomeScreenSettings['showOn'] })}>
                <MenuItem value="every_power_on">Every time the TV is switched on</MenuItem>
                <MenuItem value="new_guest">Once per stay, the first time after check-in</MenuItem>
                <MenuItem value="never">Never: TVs open straight on the guest menu</MenuItem>
              </TextField>
              <Box>
                <Typography variant="subtitle2" sx={{ mb: 1 }}>Editing language</Typography>
                <ToggleButtonGroup size="small" exclusive value={language} onChange={(_e, v: string | null) => v && setLanguage(v)} aria-label="Editing language" sx={{ flexWrap: 'wrap' }}>
                  {languages.map((l) => <ToggleButton key={l} value={l}>{languageName(l)}</ToggleButton>)}
                </ToggleButtonGroup>
                <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
                  Texts below are in {languageName(language)}; the preview follows. Text left empty in a language shows in {languageName(fallback)}. The screen's own words (Wi-Fi, Check-out, Call reception…) are translated for you.{' '}
                  <Link component={RouterLink} to={`/fleet/hotels/${hotel.id}?tab=guest`}>Change the hotel's languages</Link>
                </Typography>
              </Box>
            </Stack>
          </CardContent>
        </Card>

        <Section title="Welcome" subheader="Hotel photo, guest name, room number and your message.">
          <Stack spacing={2}>
            <MediaField label="Hotel photo" kind="image" value={s.photoAssetId} assets={assets} disabled={disabled} helperText="Shown behind the welcome screen. Without one, the theme wallpaper is used."
              onChange={(id, a) => { if (a) addAsset(a); set({ photoAssetId: id }); }} />
            <TranslationField label="Welcome message" value={own.welcomeMessages} language={language} fallback={fallback} maxLength={500} disabled={disabled} multiline minRows={2}
              placeholder={`Welcome to ${hotel.name}`} onChange={(v) => setOwnField('welcomeMessages', v)} />
            <Stack direction="row" spacing={2} sx={{ flexWrap: 'wrap' }}>
              <FormControlLabel control={<Switch checked={s.showGuestName} disabled={disabled} onChange={(e) => set({ showGuestName: e.target.checked })} />} label="Guest name" />
              <FormControlLabel control={<Switch checked={s.showRoomNumber} disabled={disabled} onChange={(e) => set({ showRoomNumber: e.target.checked })} />} label="Room number" />
            </Stack>
          </Stack>
        </Section>

        <Section title="Welcome back" subheader="A warmer welcome for guests who have stayed with you before: checked in earlier under the same name." on={s.returning.enabled} disabled={disabled} onToggle={(on) => set({ returning: { ...s.returning, enabled: on } })}>
          <Stack spacing={2}>
            <TranslationField label="Title over the name" placeholder="Welcome back" value={s.returning.title} language={language} fallback={fallback} maxLength={WELCOME_LIMITS.title} disabled={disabled}
              helperText="Empty shows “Welcome back” in the guest's language." onChange={(title) => set({ returning: { ...s.returning, title } })} />
            <TranslationField label="Message" placeholder="It is lovely to see you again." value={s.returning.message} language={language} fallback={fallback} maxLength={WELCOME_LIMITS.text} disabled={disabled} multiline minRows={2}
              helperText="Shown in place of the welcome message. Empty keeps the welcome message." onChange={(message) => set({ returning: { ...s.returning, message } })} />
          </Stack>
        </Section>

        <Section title="Seasonal welcomes" subheader="Christmas, New Year, Easter: between the dates you choose, the welcome screen shows the season's title, message and photo.">
          <SeasonsEditor seasons={s.seasons} language={language} fallback={fallback} assets={assets} disabled={disabled} onChange={(seasons) => set({ seasons })} onAsset={addAsset} />
        </Section>

        <Section title="Wi-Fi" subheader="Guests scan the QR code to join without typing." on={s.wifi.enabled} disabled={disabled} onToggle={(on) => set({ wifi: { ...s.wifi, enabled: on } })}>
          <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' } }}>
            <TextField label="Guest Wi-Fi name" value={own.wifiSsid} disabled={disabled} onChange={(e) => setOwnField('wifiSsid', e.target.value)} slotProps={{ htmlInput: { maxLength: 32 } }} />
            <PasswordField label="Guest Wi-Fi password" value={own.wifiPassword} disabled={disabled} onChange={(e) => setOwnField('wifiPassword', e.target.value)} autoComplete="off" slotProps={{ htmlInput: { maxLength: 63 } }} />
            <TextField select label="Security" value={s.wifi.security} disabled={disabled} onChange={(e) => set({ wifi: { ...s.wifi, security: e.target.value as WelcomeScreenSettings['wifi']['security'] } })}>
              <MenuItem value="WPA">WPA / WPA2 / WPA3</MenuItem>
              <MenuItem value="WEP">WEP</MenuItem>
              <MenuItem value="nopass">Open network, no password</MenuItem>
            </TextField>
            <FormControlLabel control={<Switch checked={s.wifi.showQr} disabled={disabled} onChange={(e) => set({ wifi: { ...s.wifi, showQr: e.target.checked } })} />} label="QR code" />
          </Box>
          {!own.wifiSsid.trim() && <Alert severity="info" sx={{ mt: 2 }}>Enter the guest Wi-Fi name, or TVs leave this card out.</Alert>}
        </Section>

        <Section title="Time and weather">
          <Stack spacing={2}>
            <FormControlLabel control={<Switch checked={s.clock.enabled} disabled={disabled} onChange={(e) => set({ clock: { enabled: e.target.checked } })} />} label="Clock and date" />
            <FormControlLabel control={<Switch checked={s.weather.enabled} disabled={disabled} onChange={(e) => set({ weather: { ...s.weather, enabled: e.target.checked } })} />} label="Local weather" />
            {s.weather.enabled && (
              <>
                <LocationSearch disabled={disabled} onPick={(r) => set({ weather: { ...s.weather, latitude: r.latitude, longitude: r.longitude, locationName: r.name } })} />
                <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr', sm: '2fr 1fr' }, alignItems: 'center' }}>
                  <TextField label="Place name on the TV" value={s.weather.locationName} disabled={disabled} onChange={(e) => set({ weather: { ...s.weather, locationName: e.target.value } })} slotProps={{ htmlInput: { maxLength: WELCOME_LIMITS.location } }}
                    helperText={s.weather.latitude !== null ? `${s.weather.latitude.toFixed(4)}, ${s.weather.longitude?.toFixed(4)}` : 'Find the town above'} error={s.weather.latitude === null} />
                  <ToggleButtonGroup size="small" exclusive value={s.weather.unit} disabled={disabled} onChange={(_e, v: WelcomeScreenSettings['weather']['unit'] | null) => v && set({ weather: { ...s.weather, unit: v } })} aria-label="Temperature unit">
                    <ToggleButton value="celsius">°C</ToggleButton>
                    <ToggleButton value="fahrenheit">°F</ToggleButton>
                  </ToggleButtonGroup>
                </Box>
                {weather.error && <Alert severity="warning">{errorMessage(weather.error)}</Alert>}
                <Typography variant="caption" color="text.secondary">Weather from Open-Meteo, refreshed every 30 minutes.</Typography>
              </>
            )}
          </Stack>
        </Section>

        <Section title="Check-out and restaurant hours" subheader="Shown on the welcome screen and in the guest menu under Restaurant hours.">
          <Stack spacing={2}>
            <Stack direction="row" spacing={2} sx={{ alignItems: 'center' }}>
              <FormControlLabel control={<Switch checked={s.checkOut.enabled} disabled={disabled} onChange={(e) => set({ checkOut: { enabled: e.target.checked } })} />} label="Check-out time" sx={{ flex: 1 }} />
              <TextField label="Check-out by" type="time" size="small" value={own.checkOutTime} disabled={disabled} onChange={(e) => setOwnField('checkOutTime', e.target.value)} />
            </Stack>
            {MEALS.map((m) => {
              const meal = s[m];
              const setMeal = (patch: Partial<typeof meal>) => set({ [m]: { ...meal, ...patch } } as Partial<WelcomeScreenSettings>);
              return (
                <Stack key={m} spacing={2}>
                  <FormControlLabel control={<Switch checked={meal.enabled} disabled={disabled} onChange={(e) => setMeal({ enabled: e.target.checked })} />} label={`${MEAL_NAMES[m]} hours`} />
                  {meal.enabled && (
                    <>
                      <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: '1fr 1fr' }}>
                        <TextField label={`${MEAL_NAMES[m]} from`} type="time" value={meal.startTime} disabled={disabled} onChange={(e) => setMeal({ startTime: e.target.value })} />
                        <TextField label={`${MEAL_NAMES[m]} until`} type="time" value={meal.endTime} disabled={disabled} onChange={(e) => setMeal({ endTime: e.target.value })} />
                      </Box>
                      <TranslationField label="Where" placeholder="e.g. Restaurant, ground floor" value={meal.note} language={language} fallback={fallback} maxLength={WELCOME_LIMITS.itemDescription} disabled={disabled}
                        onChange={(note) => setMeal({ note })} />
                    </>
                  )}
                </Stack>
              );
            })}
          </Stack>
        </Section>

        <Section title="Reception" subheader="The number to dial, and a button that asks reception to call the room." on={s.reception.enabled} disabled={disabled} onToggle={(on) => set({ reception: { ...s.reception, enabled: on } })}>
          <Stack spacing={2}>
            <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr', sm: '2fr 1fr' } }}>
              <TextField label="Reception phone" value={s.reception.phone} placeholder={hotel.phone || 'e.g. 9'} disabled={disabled} onChange={(e) => set({ reception: { ...s.reception, phone: e.target.value } })}
                helperText={hotel.phone ? `Empty uses the hotel's phone, ${hotel.phone}` : undefined} slotProps={{ htmlInput: { maxLength: WELCOME_LIMITS.phone, inputMode: 'tel' } }} />
              <TextField label="Extension" value={s.reception.extension} disabled={disabled} onChange={(e) => set({ reception: { ...s.reception, extension: e.target.value } })} slotProps={{ htmlInput: { maxLength: WELCOME_LIMITS.extension } }} />
            </Box>
            <FormControlLabel control={<Switch checked={s.reception.callButton} disabled={disabled} onChange={(e) => set({ reception: { ...s.reception, callButton: e.target.checked } })} />} label={'"Call reception" button'} />
            {s.reception.callButton && (
              <Typography variant="body2" color="text.secondary">
                When a guest presses it, staff get a "Guest call request" alert with the room number{can('monitoring.read') ? <> under <Link component={RouterLink} to="/alerts">Alerts</Link></> : ''}, plus any email or webhook notifications set up for alerts. Resolve it once you have called back.
              </Typography>
            )}
          </Stack>
        </Section>

        <Section title="Quick tiles" subheader="Hotel info, restaurant and room service menu, spa, things to do nearby, or your own. Guests open them with the remote.">
          <TilesEditor tiles={s.tiles} language={language} fallback={fallback} assets={assets} disabled={disabled} onChange={(tiles) => set({ tiles })} onAsset={addAsset} onPreview={setOpenTile} />
        </Section>

        <Section title="Streaming apps" subheader="Netflix, YouTube, Klani Im… The Streaming card lists the apps installed on each TV, yours first." on={s.streaming.enabled} disabled={disabled} onToggle={(on) => set({ streaming: { ...s.streaming, enabled: on } })}>
          <StreamingEditor value={s.streaming} disabled={disabled} onChange={(streaming) => set({ streaming })} />
        </Section>

        <Section title="Cast to this TV" subheader="A menu card that shows guests how to play videos from their own phone with the TV's built-in Chromecast." on={s.cast.enabled} disabled={disabled} onToggle={(on) => set({ cast: { ...s.cast, enabled: on } })}>
          <Stack spacing={1}>
            <Typography variant="body2" color="text.secondary">
              The TV shows three steps: join the guest Wi-Fi (with a QR code), open an app such as Netflix or YouTube, and tap the cast button to choose this TV by its name.
            </Typography>
            {!own.wifiSsid.trim() && <Alert severity="info">Add the guest Wi-Fi above so the TV can show its QR code.</Alert>}
            <Alert severity="warning" variant="outlined">
              Phones can only find the TV on the same network. Ask your network provider to keep each room's devices apart (client isolation with casting per room), so guests never see other rooms' TVs.
            </Alert>
          </Stack>
        </Section>

        <Section title="Wake-up alarm" subheader="Guests set an alarm on the TV; it switches the TV on and plays music, getting louder." on={s.alarm.enabled} disabled={disabled} onToggle={(on) => set({ alarm: { ...s.alarm, enabled: on } })}>
          <Stack spacing={2}>
            <MediaField label="Alarm music" kind="audio" value={s.alarm.soundAssetId} assets={assets} disabled={disabled} helperText="Without one, TVs play a gentle chime."
              onChange={(id, a) => { if (a) addAsset(a); set({ alarm: { ...s.alarm, soundAssetId: id } }); }} />
            <Box>
              <Typography variant="body2" id="alarm-volume">Loudest volume {s.alarm.volumePercent}%</Typography>
              <Slider value={s.alarm.volumePercent} min={10} max={100} step={5} disabled={disabled} onChange={(_e, v) => set({ alarm: { ...s.alarm, volumePercent: v as number } })} aria-labelledby="alarm-volume" />
            </Box>
            <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' } }}>
              <TextField label="Snooze (minutes)" type="number" value={s.alarm.snoozeMinutes} disabled={disabled} onChange={(e) => set({ alarm: { ...s.alarm, snoozeMinutes: Number(e.target.value) } })}
                slotProps={{ htmlInput: { min: ALARM_LIMITS.snoozeMinutes.min, max: ALARM_LIMITS.snoozeMinutes.max } }}
                error={s.alarm.snoozeMinutes < ALARM_LIMITS.snoozeMinutes.min || s.alarm.snoozeMinutes > ALARM_LIMITS.snoozeMinutes.max} />
              <TextField label="Stops by itself after (minutes)" type="number" value={s.alarm.ringMinutes} disabled={disabled} onChange={(e) => set({ alarm: { ...s.alarm, ringMinutes: Number(e.target.value) } })}
                slotProps={{ htmlInput: { min: ALARM_LIMITS.ringMinutes.min, max: ALARM_LIMITS.ringMinutes.max } }}
                error={s.alarm.ringMinutes < ALARM_LIMITS.ringMinutes.min || s.alarm.ringMinutes > ALARM_LIMITS.ringMinutes.max} />
            </Box>
          </Stack>
        </Section>

        <Section title="Today's promotions" subheader="A dinner offer, a happy hour: shown on their days until their end time.">
          <PromotionsEditor promotions={s.promotions} language={language} fallback={fallback} assets={assets} disabled={disabled} onChange={(promotions) => set({ promotions })} onAsset={addAsset} />
        </Section>

        <Section title="Opening screen" subheader="A few seconds of your logo or hotel name, large and centred, each time the TV is switched on. Any remote key skips it." on={s.opening.enabled} disabled={disabled} onToggle={(on) => set({ opening: { ...s.opening, enabled: on } })}>
          <Stack spacing={2}>
            <TranslationField label="Line under the name" placeholder="e.g. Hotel & Spa" value={s.opening.tagline} language={language} fallback={fallback} maxLength={WELCOME_LIMITS.tagline} disabled={disabled}
              onChange={(tagline) => set({ opening: { ...s.opening, tagline } })} />
            <Box>
              <Typography variant="body2" id="opening-seconds">Shown for {s.opening.seconds} seconds</Typography>
              <Slider value={s.opening.seconds} min={WELCOME_LIMITS.openingSeconds.min} max={WELCOME_LIMITS.openingSeconds.max} step={1} marks disabled={disabled}
                onChange={(_e, v) => set({ opening: { ...s.opening, seconds: v as number } })} aria-labelledby="opening-seconds" />
            </Box>
          </Stack>
        </Section>

        <Section title="Power-on video or music">
          <Stack spacing={2}>
            <ToggleButtonGroup size="small" exclusive value={s.intro.mode} disabled={disabled} onChange={(_e, v: IntroMode | null) => v && set({ intro: { ...s.intro, mode: v } })} aria-label="Power-on media">
              {introKinds.map((k) => <ToggleButton key={k.value} value={k.value}>{k.label}</ToggleButton>)}
            </ToggleButtonGroup>
            {s.intro.mode === 'video' && (
              <MediaField label="Hotel video" kind="video" value={s.intro.videoAssetId} assets={assets} disabled={disabled} helperText="Plays full screen before the welcome screen. Any remote key skips it."
                onChange={(id, a) => { if (a) addAsset(a); set({ intro: { ...s.intro, videoAssetId: id } }); }} />
            )}
            {s.intro.mode === 'music' && (
              <MediaField label="Background music" kind="audio" value={s.intro.musicAssetId} assets={assets} disabled={disabled} helperText="Plays quietly while the welcome screen shows, and stops when the guest moves on."
                onChange={(id, a) => { if (a) addAsset(a); set({ intro: { ...s.intro, musicAssetId: id } }); }} />
            )}
            {s.intro.mode !== 'none' && (
              <Box sx={{ display: 'grid', gap: 3, gridTemplateColumns: { xs: '1fr', sm: '2fr 1fr' }, alignItems: 'center' }}>
                <Box>
                  <Typography variant="body2" id="intro-volume">Volume {s.intro.volumePercent}%</Typography>
                  <Slider value={s.intro.volumePercent} min={0} max={100} step={5} disabled={disabled} onChange={(_e, v) => set({ intro: { ...s.intro, volumePercent: v as number } })} aria-labelledby="intro-volume" />
                </Box>
                <TextField label="Stop after (seconds)" type="number" value={s.intro.maxSeconds} disabled={disabled}
                  onChange={(e) => set({ intro: { ...s.intro, maxSeconds: Number(e.target.value) } })}
                  slotProps={{ htmlInput: { min: WELCOME_LIMITS.introSeconds.min, max: WELCOME_LIMITS.introSeconds.max } }}
                  error={s.intro.maxSeconds < WELCOME_LIMITS.introSeconds.min || s.intro.maxSeconds > WELCOME_LIMITS.introSeconds.max} />
              </Box>
            )}
          </Stack>
        </Section>

        <Section
          title="Language switcher"
          subheader={languages.length > 1 ? `A button at the top lets guests switch between ${languages.map(languageName).join(', ')}.` : 'The hotel offers one language. Add more under Guest experience.'}
          on={s.languageSwitcher.enabled}
          disabled={disabled}
          onToggle={(on) => set({ languageSwitcher: { enabled: on } })}
        />

        {can('rooms.read') && <WakeUpAlarmsCard hotelId={hotel.id} timeZone={hotel.timezone} canEdit={canEdit && can('rooms.update')} alarmsOn={initial.s.alarm.enabled} />}

        {canEdit && (
          <Card sx={{ position: 'sticky', bottom: 8, zIndex: 2 }}>
            <CardContent sx={{ py: 1.5, '&:last-child': { pb: 1.5 } }}>
              <Stack direction="row" spacing={2} sx={{ alignItems: 'center' }}>
                <Button variant="contained" onClick={() => void save()} disabled={!dirty} loading={saveWelcome.isPending || updateHotel.isPending}>Save changes</Button>
                <Button onClick={() => { setForm(initial.s); setOwn(initial.h); setError(null); }} disabled={!dirty || saveWelcome.isPending}>Discard</Button>
                {saved && !dirty && <Typography variant="body2" color="text.secondary">Saved. TVs update within seconds.</Typography>}
                {dirty && <Typography variant="body2" color="text.secondary">Unsaved changes</Typography>}
              </Stack>
              {error && <Alert severity="error" sx={{ mt: 1.5 }}>{error}</Alert>}
            </CardContent>
          </Card>
        )}
      </Stack>

      <Stack spacing={2} sx={{ position: { lg: 'sticky' }, top: { lg: 16 } }}>
        <Card>
          <CardHeader title="Live preview" subheader={s.enabled ? 'As the TVs will show it once saved.' : 'Switched off: TVs go straight to the home screen.'} slotProps={{ title: { variant: 'subtitle1', component: 'h2' } }} />
          <CardContent sx={{ pt: 0 }}>
            <Stack spacing={1.5}>
              <WelcomePreview
                settings={s}
                assets={assets}
                hotel={previewHotel}
                theme={theme?.published ?? DEFAULT_THEME_SETTINGS}
                themeMediaPath={theme?.mediaPath ?? ''}
                language={language}
                guest={sampleGuest ? { name: 'Anna Müller', roomNumber: '204' } : null}
                special={previewSpecial || null}
                weather={weather.data ?? null}
                openTileId={openTile}
                onOpenTile={(id) => setOpenTile((cur) => (cur === id ? null : id))}
              />
              <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2} sx={{ alignItems: { sm: 'center' } }}>
                <TextField select size="small" label="Preview language" value={language} onChange={(e) => setLanguage(e.target.value)} sx={{ minWidth: 180 }}>
                  {languages.map((l) => <MenuItem key={l} value={l}>{languageName(l)}</MenuItem>)}
                </TextField>
                <FormControlLabel control={<Switch checked={sampleGuest} onChange={(e) => setSampleGuest(e.target.checked)} />} label="With a checked-in guest" />
                {(s.returning.enabled || s.seasons.length > 0) && (
                  <TextField select size="small" label="Welcome" value={s.seasons.some((x) => x.id === previewSpecial) || previewSpecial === 'returning' ? previewSpecial : ''} onChange={(e) => setPreviewSpecial(e.target.value)} sx={{ minWidth: 180 }}>
                    <MenuItem value="">Everyday</MenuItem>
                    {s.returning.enabled && <MenuItem value="returning">Returning guest</MenuItem>}
                    {s.seasons.map((x, i) => <MenuItem key={x.id} value={x.id}>{translate(x.title, language, fallback) || `Season ${i + 1}`}</MenuItem>)}
                  </TextField>
                )}
                {openTile && <Button size="small" onClick={() => setOpenTile(null)}>Close tile</Button>}
              </Stack>
              <Typography variant="caption" color="text.secondary">Click a tile in the preview to see it open. Each TV shows its own room and guest.</Typography>
            </Stack>
          </CardContent>
        </Card>
        <WebPageCard hotelId={hotel.id} webPageKey={screen.data?.webPageKey ?? null} canEdit={canEdit} />
      </Stack>
    </Box>
  );
}
