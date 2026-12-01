import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { DEFAULT_THEME_SETTINGS, type Hotel } from '@hle/shared';
import { TvPreview } from '../src/components/fleet/TvPreview';

const hotel = {
  id: 'h1', name: 'Harbour View', timezone: 'UTC', defaultLanguage: 'en', welcomeMessages: { en: 'Welcome to the harbour' },
  wifiSsid: 'HV-Guest', wifiPassword: 'sea', checkOutTime: '11:00', logoUrl: null, accentColor: '#F5B301',
} as unknown as Hotel;

describe('TvPreview', () => {
  it('draws the full photo layout with the menu on the left', () => {
    render(<TvPreview settings={{ ...DEFAULT_THEME_SETTINGS, layout: 'full_photo' }} mediaPath="/media/themes/t/" hotel={hotel} roomNumber="214" />);
    expect(screen.getByTestId('preview-side-menu').textContent).toContain('Restaurant');
  });

  it('shows the hotel content the theme allows', () => {
    const { rerender, container } = render(<TvPreview settings={{ ...DEFAULT_THEME_SETTINGS, showRoomNumber: true }} mediaPath="/media/themes/t/" hotel={hotel} roomNumber="214" />);
    expect(screen.getByText('Welcome to the harbour')).toBeTruthy();
    expect(screen.getByText('Room 214')).toBeTruthy();
    expect(screen.getByText(/Wi-Fi HV-Guest · password sea/)).toBeTruthy();
    expect(container.querySelectorAll('img')).toHaveLength(0);

    rerender(
      <TvPreview
        settings={{ ...DEFAULT_THEME_SETTINGS, showWifi: false, showRoomNumber: false, showClock: false, wallpapers: ['wallpaper-a.jpg', 'wallpaper-b.jpg'] }}
        mediaPath="/media/themes/t/"
        hotel={hotel}
        roomNumber="214"
      />,
    );
    expect(screen.queryByText('Room 214')).toBeNull();
    expect(screen.queryByText(/Wi-Fi/)).toBeNull();
    expect(screen.getByText('Check-out by 11:00')).toBeTruthy();
    // Smaller copies made by the server, not the full-size files the TVs get.
    const images = [...container.querySelectorAll('img')];
    expect(images.map((i) => i.getAttribute('src'))).toEqual(['/media/themes/t/wallpaper-a.jpg?w=960', '/media/themes/t/wallpaper-b.jpg?w=960']);
    expect(images[0]!.getAttribute('srcset')).toBe('/media/themes/t/wallpaper-a.jpg?w=480 480w, /media/themes/t/wallpaper-a.jpg?w=960 960w, /media/themes/t/wallpaper-a.jpg?w=1440 1440w');
  });
});
