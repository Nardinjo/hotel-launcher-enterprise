import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { DEFAULT_THEME_SETTINGS, DEFAULT_WELCOME_SETTINGS, type Hotel, type WelcomePromotion, type WelcomeScreenSettings } from '@hle/shared';
import { WelcomePreview, type WelcomePreviewProps } from '../src/components/fleet/WelcomePreview';

const hotel = {
  id: 'h1', name: 'Harbour View', timezone: 'Europe/Tirane', defaultLanguage: 'en', guestLanguages: ['en', 'de'], phone: '+355 4 111 2222',
  welcomeMessages: { en: 'Welcome to the harbour', de: 'Willkommen am Hafen' }, wifiSsid: 'HV-Guest', wifiPassword: 'sea-breeze', checkOutTime: '11:00', logoUrl: null, accentColor: '#F5B301',
} as unknown as Hotel;

// Friday 28 November 2026, 10:00 in Tirana.
const now = new Date('2026-11-27T09:00:00Z');
const photo = { id: 'p1', name: 'Lobby', kind: 'image' as const, url: '/media/library/lobby.jpg', thumbnailUrl: '/media/library/lobby-thumb.jpg' };

const base = (s: Partial<WelcomeScreenSettings> = {}): WelcomePreviewProps => ({
  settings: { ...DEFAULT_WELCOME_SETTINGS, enabled: true, showRoomNumber: true, ...s },
  assets: { p1: photo },
  hotel,
  theme: DEFAULT_THEME_SETTINGS,
  themeMediaPath: '/media/themes/t/',
  language: 'en',
  guest: { name: 'Anna Müller', roomNumber: '204' },
  weather: { temperature: 19, high: 21, low: 10, unit: 'celsius', condition: 'partly_cloudy', isDay: true, observedAt: now.toISOString() },
  now,
});

describe('WelcomePreview', () => {
  it('shows a returning guest and a season the way the TV picks them', () => {
    const special = base({
      returning: { enabled: true, title: {}, message: { en: 'Lovely to see you again.' } },
      seasons: [{ id: 'xmas', enabled: true, title: { en: "Season's greetings" }, message: { en: 'A warm and peaceful Christmas.' }, photoAssetId: 'p1', startDate: '2026-12-20', endDate: '2026-12-26' }],
    });
    const { rerender } = render(<WelcomePreview {...special} />);
    expect(screen.queryByTestId('preview-special')).toBeNull();
    expect(screen.getByText('Welcome to the harbour')).toBeTruthy();

    rerender(<WelcomePreview {...special} special="returning" />);
    expect(screen.getByTestId('preview-special').textContent).toContain('Welcome back');
    expect(screen.getByText('Lovely to see you again.')).toBeTruthy();

    rerender(<WelcomePreview {...special} special="xmas" language="de" />);
    expect(screen.getByTestId('preview-special').textContent).toBe("Season's greetings");
    expect(screen.getByText('A warm and peaceful Christmas.')).toBeTruthy();
  });

  it('shows the guest, the stay, Wi-Fi with its QR code, reception and the tiles', () => {
    const { container } = render(<WelcomePreview {...base({ breakfast: { enabled: true, startTime: '07:00', endTime: '10:30', note: { en: 'Ground floor' } }, reception: { enabled: true, phone: '', extension: '9', callButton: true } })} />);
    expect(screen.getByText('Room 204')).toBeTruthy();
    expect(screen.getByText('Welcome, Anna Müller')).toBeTruthy();
    expect(screen.getByText('Welcome to the harbour')).toBeTruthy();
    // With the QR code, the network and password are only inside it.
    expect(screen.getByLabelText('Wi-Fi QR code')).toBeTruthy();
    expect(screen.queryByText('HV-Guest')).toBeNull();
    expect(screen.queryByText('sea-breeze')).toBeNull();
    expect(screen.getByText('11:00')).toBeTruthy();
    expect(screen.getByText(/Ground floor/)).toBeTruthy();
    expect(screen.getByText('+355 4 111 2222')).toBeTruthy();
    expect(screen.getByText(/Call reception/)).toBeTruthy();
    for (const t of ['Hotel info', 'Restaurant & room service', 'Spa', 'Things to do nearby']) expect(screen.getByText(t)).toBeTruthy();
    expect(screen.getByTestId('preview-language').textContent).toContain('English');
    expect(container.querySelector('img')).toBeNull();
  });

  it('shows lunch and dinner hours next to breakfast', () => {
    render(<WelcomePreview {...base({ dinner: { enabled: true, startTime: '19:00', endTime: '22:30', note: { en: 'Terrace' } } })} language="en" />);
    expect(screen.getByText(/Dinner/).textContent).toContain('19:00–22:30');
    expect(screen.getByText(/Terrace/)).toBeTruthy();
    expect(screen.queryByText(/Lunch/)).toBeNull();
  });

  it('writes out the Wi-Fi network and password only when the QR code is off', () => {
    render(<WelcomePreview {...base({ wifi: { ...DEFAULT_WELCOME_SETTINGS.wifi, enabled: true, showQr: false } })} />);
    expect(screen.queryByLabelText('Wi-Fi QR code')).toBeNull();
    expect(screen.getByText('HV-Guest')).toBeTruthy();
    expect(screen.getByText('sea-breeze')).toBeTruthy();
  });

  it('follows the language, falling back to the default language for untranslated text', () => {
    render(<WelcomePreview {...base({ weather: { enabled: true, latitude: 41.3, longitude: 19.8, locationName: 'Tirana', unit: 'celsius' }, tiles: [{ id: 'golf', kind: 'custom', enabled: true, title: { en: 'Golf' }, body: {}, imageAssetId: null, items: [], links: [] }] })} language="de" />);
    expect(screen.getByText('Zimmer 204')).toBeTruthy();
    expect(screen.getByText('Willkommen am Hafen')).toBeTruthy();
    expect(screen.getByText('Golf')).toBeTruthy();
    expect(screen.getByText(/Check-out/)).toBeTruthy();
    expect(screen.getByText(/Rezeption anrufen/)).toBeTruthy();
    expect(screen.getByText('Tirana · Teilweise bewölkt')).toBeTruthy();
    expect(screen.getByText(/19°/)).toBeTruthy();
  });

  it("leaves out what is switched off and shows only today's promotions", () => {
    const promotions: WelcomePromotion[] = [
      { id: 'a', enabled: true, title: { en: 'Happy hour' }, body: { en: 'Two for one' }, imageAssetId: 'p1', startDate: null, endDate: null, daysOfWeek: [5], startTime: '17:00', endTime: '19:00' },
      { id: 'b', enabled: true, title: { en: 'Sunday brunch' }, body: {}, imageAssetId: null, startDate: null, endDate: null, daysOfWeek: [0], startTime: '00:00', endTime: '00:00' },
    ];
    render(
      <WelcomePreview
        {...base({
          wifi: { ...DEFAULT_WELCOME_SETTINGS.wifi, enabled: false },
          reception: { ...DEFAULT_WELCOME_SETTINGS.reception, enabled: false },
          checkOut: { enabled: false },
          showRoomNumber: false,
          languageSwitcher: { enabled: false },
          photoAssetId: 'p1',
          promotions,
        })}
        guest={null}
      />,
    );
    expect(screen.queryByText('Room 204')).toBeNull();
    expect(screen.queryByText(/Anna/)).toBeNull();
    expect(screen.queryByText('HV-Guest')).toBeNull();
    expect(screen.queryByText(/Call reception/)).toBeNull();
    expect(screen.queryByTestId('preview-language')).toBeNull();
    expect(screen.getByText('Happy hour')).toBeTruthy();
    expect(screen.getByText('17:00–19:00')).toBeTruthy();
    expect(screen.queryByText('Sunday brunch')).toBeNull();
    const imgs = [...document.querySelectorAll('img')].map((i) => i.getAttribute('src'));
    expect(imgs).toContain('/media/library/lobby.jpg?w=960');
  });

  it('opens a tile with its menu', () => {
    const tiles = [{ id: 'dining', kind: 'dining' as const, enabled: true, title: {}, body: { en: 'Served 24 hours' }, imageAssetId: null, items: [{ name: { en: 'Club sandwich' }, description: { en: 'With fries' }, price: '€12' }], links: [] }];
    let opened: string | null = null;
    const { rerender } = render(<WelcomePreview {...base({ tiles })} onOpenTile={(id) => (opened = id)} />);
    fireEvent.click(screen.getByRole('button', { name: 'Open Restaurant & room service' }));
    expect(opened).toBe('dining');
    rerender(<WelcomePreview {...base({ tiles })} openTileId="dining" onOpenTile={() => undefined} />);
    const panel = screen.getByTestId('preview-tile');
    expect(within(panel).getByText('Served 24 hours')).toBeTruthy();
    expect(within(panel).getByText('Club sandwich')).toBeTruthy();
    expect(within(panel).getByText('€12')).toBeTruthy();
  });
});
