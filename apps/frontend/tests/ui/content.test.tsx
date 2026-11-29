import { describe, expect, it } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import type { DeviceConfig } from '@hle/shared';
import { hotelWithTv, signIn, tvGet, unique } from './harness';

describe('content that reaches the TVs', () => {
  it('sets up a hotel’s welcome screen with a promotion and a call button, and the hotel’s TV gets it', async () => {
    const { hotel, tv } = await hotelWithTv();
    const { user } = await signIn(`/fleet/hotels/${hotel.id}?tab=welcome`);

    await user.click(await screen.findByRole('switch', { name: /Show the welcome screen/ }));
    await user.type(screen.getByLabelText(/^Guest Wi-Fi name/), 'Harbour-Guest');
    await user.type(screen.getByLabelText(/^Extension/), '9');
    await user.click(screen.getByRole('button', { name: 'Add promotion' }));
    await user.type(screen.getByLabelText(/^Title · English/), 'Happy hour');
    await user.click(screen.getByRole('switch', { name: 'Show Spa' }));

    // The preview follows the edits before they are saved.
    const preview = screen.getByRole('img', { name: 'Preview of the TV welcome screen' });
    // The network name is inside the QR code, not written out.
    expect(within(preview).getByLabelText('Wi-Fi QR code')).toBeInTheDocument();
    expect(within(preview).queryByText('Harbour-Guest')).not.toBeInTheDocument();
    expect(within(preview).getByText('Happy hour')).toBeInTheDocument();
    expect(within(preview).queryByText('Spa')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    await screen.findByText('Saved. TVs update within seconds.');

    const config = await tvGet<DeviceConfig>(tv, '/device/config');
    expect(config.welcome?.wifi?.ssid).toBe('Harbour-Guest');
    expect(config.welcome?.reception).toMatchObject({ extension: '9', callButton: true });
    expect(config.welcome?.promotions.map((p) => p.title.en)).toEqual(['Happy hour']);
    expect(config.welcome?.tiles.map((t) => t.kind)).toEqual(['about', 'hotel_info', 'dining', 'nearby']);
  });

  it('builds a theme, publishes it, gives it to a hotel, and the hotel’s TV gets its colours', async () => {
    const { hotel, tv } = await hotelWithTv();
    const name = unique('Sunset theme');
    const { user } = await signIn('/branding');

    await user.click(await screen.findByRole('button', { name: 'New theme' }));
    const create = await screen.findByRole('dialog');
    await user.type(within(create).getByLabelText(/^Name/), name);
    await user.click(within(create).getByRole('button', { name: 'Create' }));
    expect(await screen.findByRole('heading', { name })).toBeInTheDocument();

    const background = await screen.findByLabelText('Background', { selector: 'input[type=text], input:not([type])' });
    await user.clear(background);
    await user.type(background, '#7A1F3D');
    await user.click(screen.getByRole('button', { name: 'Save draft' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Publish' })).toBeEnabled());
    await user.click(screen.getByRole('button', { name: 'Publish' }));
    const confirm = await screen.findByRole('dialog', { name: `Publish ${name}?` });
    await user.type(within(confirm).getByLabelText('What changed (optional)'), 'Warmer background');
    await user.click(within(confirm).getByRole('button', { name: 'Publish' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    await user.click(screen.getByRole('tab', { name: /^Hotels/ }));
    await user.click(await screen.findByRole('checkbox', { name: hotel.name }));
    await user.click(screen.getByRole('button', { name: 'Save hotels' }));
    await screen.findByRole('tab', { name: 'Hotels (1)' });

    const config = await tvGet<DeviceConfig>(tv, '/device/config');
    expect(config.branding.backgroundColor).toBe('#7A1F3D');
    expect(config.branding.version).toBe(1);
  });

  it('makes a channel lineup by hand and from a playlist file, and the hotel’s TV gets the channels', async () => {
    const { hotel, tv } = await hotelWithTv();
    const name = unique('Lobby channels');
    const { user } = await signIn('/iptv');

    await user.click(await screen.findByRole('button', { name: 'New lineup' }));
    const create = await screen.findByRole('dialog');
    await user.type(within(create).getByLabelText(/^Name/), name);
    await user.click(within(create).getByRole('button', { name: 'Create' }));
    expect(await screen.findByRole('heading', { name })).toBeInTheDocument();

    // One channel by hand.
    await user.click(await screen.findByRole('button', { name: 'Add channel' }));
    const channel = await screen.findByRole('dialog', { name: 'Add channel' });
    const number = within(channel).getByLabelText(/^Number/);
    expect(number).toHaveValue('1'); // the next free number
    await user.clear(number);
    await user.type(number, '5');
    await user.type(within(channel).getByLabelText(/^Name/), 'Hotel Info');
    await user.type(within(channel).getByLabelText(/^Stream address/), 'http://10.0.0.2/info.m3u8');
    await user.click(within(channel).getByRole('button', { name: 'Add channel' }));
    expect(await screen.findByRole('switch', { name: 'Show Hotel Info on TVs' })).toBeChecked();

    // Two more from an M3U file, checked first, then added.
    await user.click(screen.getByRole('button', { name: /Import M3U/ }));
    const importer = await screen.findByRole('dialog');
    const playlist = '#EXTM3U\n#EXTINF:-1 tvg-chno="2" group-title="News",World News\nhttp://10.0.0.2/news.m3u8\n#EXTINF:-1 tvg-chno="3" group-title="Sport",Match Day\nudp://@239.1.1.3:1234\n';
    await user.upload(within(importer).getByLabelText('Playlist file'), new File([playlist], 'hotel.m3u', { type: 'audio/x-mpegurl' }));
    await user.click(within(importer).getByRole('button', { name: 'Check playlist' }));
    expect(await within(importer).findByText(/2 channels in the playlist: 2 new channels, 0 updated/)).toBeInTheDocument();
    await user.click(within(importer).getByRole('button', { name: 'Import' }));
    await user.click(await within(importer).findByRole('button', { name: 'Close' }));
    expect(await screen.findByRole('tab', { name: 'Channels (3)' })).toBeInTheDocument();

    // Hidden from TVs with its switch.
    await user.click(screen.getByRole('switch', { name: 'Show Match Day on TVs' }));
    await waitFor(() => expect(screen.getByRole('switch', { name: 'Show Match Day on TVs' })).not.toBeChecked());

    // Given to the hotel; its TV gets the two channels still shown.
    await user.click(screen.getByRole('tab', { name: /^Hotels/ }));
    await user.click(await screen.findByRole('checkbox', { name: hotel.name }));
    await user.click(screen.getByRole('button', { name: 'Save hotels' }));
    await screen.findByRole('tab', { name: 'Hotels (1)' });
    const lineup = await tvGet<{ channels: { number: number; name: string }[] }>(tv, '/device/channels');
    expect(lineup.channels.map((c) => [c.number, c.name])).toEqual([[2, 'World News'], [5, 'Hotel Info']]);
  });
});
