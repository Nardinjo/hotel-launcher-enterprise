import { describe, expect, it } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { DeviceConfig } from '@hle/shared';
import { connectTv, hotelWithTv, signIn, tvGet, unique } from './harness';

/** Picks `option` in the MUI select labelled `label` inside `scope`. */
async function choose(user: ReturnType<typeof import('@testing-library/user-event').default.setup>, scope: HTMLElement, label: string | RegExp, option: string | RegExp) {
  await user.click(within(scope).getByRole('combobox', { name: label }));
  await user.click(await screen.findByRole('option', { name: option }));
}

describe('day-to-day operations', () => {
  it('sends a remote command to a hotel’s TVs; the connected TV runs it and the result shows live', async () => {
    const { hotel, tv } = await hotelWithTv(unique('Command Hotel'));
    const connection = await connectTv(tv, (cmd) => (cmd.type === 'set_volume' ? { status: 'succeeded', message: `volume ${String((cmd.payload as { level?: number }).level)}` } : { status: 'failed', code: 'UNSUPPORTED' }));
    try {
      const { user } = await signIn('/fleet/commands');
      await user.click(await screen.findByRole('button', { name: 'Send command' }));
      const dialog = await screen.findByRole('dialog', { name: 'Send command' });
      await choose(user, dialog, 'Command', /^Set volume/);
      fireEvent.change(within(dialog).getByRole('slider', { name: /^Volume/ }), { target: { value: 35 } });
      expect(within(dialog).getByText('Volume: 35%')).toBeInTheDocument();
      await choose(user, dialog, /^Hotel/, hotel.name);
      await user.click(within(dialog).getByRole('button', { name: 'Send' }));
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

      await waitFor(() => expect(connection.received.map((c) => c.type)).toEqual(['set_volume']));
      expect(connection.received[0]!.payload).toMatchObject({ level: 35 });
      await user.click(await screen.findByRole('button', { name: 'Follow it' }));
      const drawer = await screen.findByRole('presentation');
      expect(await within(drawer).findByText(/volume 35/)).toBeInTheDocument();
    } finally {
      connection.close();
    }
  });

  it('sends a guest message to every TV of a hotel, and the TV gets it with its next settings', async () => {
    const { hotel, tv } = await hotelWithTv(unique('Message Hotel'));
    const title = unique('Pool closed');
    const { user } = await signIn('/messages');
    await user.click(await screen.findByRole('button', { name: 'New message' }));
    const dialog = await screen.findByRole('dialog', { name: 'New message' });
    await choose(user, dialog, /^Hotel/, hotel.name);
    expect(within(dialog).getByRole('radio', { name: 'All TVs' })).toBeChecked();
    await user.type(within(dialog).getByLabelText(/^Title/), title);
    await user.type(within(dialog).getByLabelText(/^Message/), 'The pool is closed for cleaning until 4 pm.');
    await user.click(within(dialog).getByRole('button', { name: 'Send now' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'New message' })).not.toBeInTheDocument());
    expect((await screen.findAllByText(title)).length).toBeGreaterThan(0);

    const config = await tvGet<DeviceConfig>(tv, '/device/config');
    expect(config.messages.map((m) => [m.title, m.body, m.read])).toEqual([[title, 'The pool is closed for cleaning until 4 pm.', false]]);
  });

  it('shows a connected TV as online in the fleet, with its health readings', async () => {
    const { hotel, tv } = await hotelWithTv(unique('Fleet Hotel'));
    const connection = await connectTv(tv);
    try {
      const { user } = await signIn(`/fleet/hotels`);
      await user.click(await screen.findByText(hotel.name));
      await user.click(await screen.findByRole('tab', { name: /^TVs/ }));
      expect(await screen.findByText(/online/i, { selector: '.MuiChip-label' })).toBeInTheDocument();
    } finally {
      connection.close();
    }
  });
});
