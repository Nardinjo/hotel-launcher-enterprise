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
});
