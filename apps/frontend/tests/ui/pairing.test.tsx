import { describe, expect, it } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import type { Hotel } from '@hle/shared';
import { adminApi, newWaitingTv, signIn, unique } from './harness';

describe('adding TVs without codes', () => {
  it('shows a TV that switched on, and adds it to a hotel and room', async () => {
    const name = unique('Harbour Hotel');
    const hotel = await adminApi<Hotel>('POST', '/hotels', { name, code: `H${Date.now().toString(36).slice(-6)}`.toUpperCase(), timezone: 'UTC' });
    await adminApi('POST', `/hotels/${hotel.id}/rooms`, { number: '312' });
    const tv = await newWaitingTv();
    expect(await tv.poll()).toMatchObject({ status: 'pending' });

    const { user } = await signIn('/fleet/devices');
    const panel = await screen.findByRole('region', { name: 'New TVs waiting to be added' });
    const row = await within(panel).findByRole('group', { name: new RegExp(tv.pending.pairingCode) });
    await user.click(within(row).getByRole('button', { name: 'Add to hotel' }));

    const dialog = await screen.findByRole('dialog', { name: 'Add this TV' });
    await user.type(within(dialog).getByLabelText(/^Hotel/), name);
    await user.click(await screen.findByRole('option', { name }));
    await user.click(within(dialog).getByLabelText(/^Room/));
    await user.click(await screen.findByRole('option', { name: /^Room 312/ }));
    await user.click(within(dialog).getByRole('button', { name: 'Add TV' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(await screen.findByText(/Room 312 added to/)).toBeInTheDocument();

    // The TV learns where it belongs the next time it asks.
    expect(await tv.poll()).toMatchObject({ status: 'claimed', hotelId: hotel.id, hotelName: name });
  });

  it('adds a TV from "Add TV", found on this network or by its IP address', async () => {
    const name = unique('Lagoon Hotel');
    const hotel = await adminApi<Hotel>('POST', '/hotels', { name, code: `L${Date.now().toString(36).slice(-6)}`.toUpperCase(), timezone: 'UTC' });
    await adminApi('POST', `/hotels/${hotel.id}/rooms`, { number: '101' });
    await adminApi('POST', `/hotels/${hotel.id}/rooms`, { number: '102' });
    const ip = `10.${Date.now() % 250}.7.${Math.floor(Math.random() * 250) + 1}`;
    const first = await newWaitingTv(ip);
    const second = await newWaitingTv();

    const { user } = await signIn('/fleet/devices');
    const addTv = async () => {
      await user.click(await screen.findByRole('button', { name: 'Add TV' }));
      return screen.findByRole('dialog', { name: 'Add a TV' });
    };
    const chooseRoom = async (row: HTMLElement, number: string) => {
      await user.click(within(row).getByRole('button', { name: 'Choose room' }));
      const dialog = await screen.findByRole('dialog', { name: 'Add this TV' });
      await user.type(within(dialog).getByLabelText(/^Hotel/), name);
      await user.click(await screen.findByRole('option', { name }));
      await user.click(within(dialog).getByLabelText(/^Room/));
      await user.click(await screen.findByRole('option', { name: new RegExp(`^Room ${number}`) }));
      await user.click(within(dialog).getByRole('button', { name: 'Add TV' }));
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    };

    // By IP address.
    let finder = await addTv();
    await user.click(within(finder).getByRole('tab', { name: 'Type the IP address' }));
    await user.type(within(finder).getByLabelText(/TV IP address/), '10.255.255.254');
    expect(await within(finder).findByText(/No TV with address 10.255.255.254 is waiting/)).toBeInTheDocument();
    await user.clear(within(finder).getByLabelText(/TV IP address/));
    await user.type(within(finder).getByLabelText(/TV IP address/), ip);
    await chooseRoom(await within(finder).findByRole('group', { name: new RegExp(first.pending.pairingCode) }), '101');
    expect(await screen.findByText(/Room 101 added to/)).toBeInTheDocument();
    expect(await first.poll()).toMatchObject({ status: 'claimed', hotelId: hotel.id });

    // On this network: the test TVs reach the server from the same address as the browser.
    finder = await addTv();
    await user.click(within(finder).getByRole('tab', { name: 'TVs on my network' }));
    await chooseRoom(await within(finder).findByRole('group', { name: new RegExp(second.pending.pairingCode) }), '102');
    expect(await screen.findByText(/Room 102 added to/)).toBeInTheDocument();
    expect(await second.poll()).toMatchObject({ status: 'claimed', hotelId: hotel.id });

    // Through a TV of the hotel: these test TVs are too old to set up others, so it says so and shows the laptop steps.
    finder = await addTv();
    await user.click(within(finder).getByLabelText(/^Hotel/));
    await user.click(await screen.findByRole('option', { name }));
    expect(await within(finder).findByText(/No TV of this hotel can set up others right now/)).toBeInTheDocument();
    await user.click(within(finder).getByRole('button', { name: 'Close' }));

    // A hotel's first TV: how to install it from a laptop.
    finder = await addTv();
    await user.click(within(finder).getByRole('tab', { name: "Hotel's first TV" }));
    expect(within(finder).getByText(/python3 hle-tv-installer.py/)).toBeInTheDocument();
  });
});
