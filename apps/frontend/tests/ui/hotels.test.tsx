import { describe, expect, it } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import { enrollTv, navigate, signIn, unique } from './harness';

describe('hotels', () => {
  it('creates a hotel, adds a room, makes an enrollment code that a TV then uses', async () => {
    const { user } = await signIn('/fleet/hotels');
    const name = unique('Lagoon Hotel');
    const code = `L${Date.now().toString(36).slice(-5)}`.toUpperCase();

    await user.click(await screen.findByRole('button', { name: 'New hotel' }));
    const form = await screen.findByRole('dialog', { name: 'New hotel' });
    await user.type(within(form).getByLabelText('Hotel name'), name);
    await user.type(within(form).getByLabelText(/^Code/), code);
    await user.type(within(form).getByLabelText('City'), 'Tripoli');
    await user.click(within(form).getByRole('button', { name: 'Create hotel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    // Creating a hotel opens it.
    expect(await screen.findByRole('heading', { name })).toBeInTheDocument();
    expect(window.location.pathname).toMatch(/^\/fleet\/hotels\/[0-9a-f-]{36}$/);

    // A room, through the room form.
    await user.click(await screen.findByRole('tab', { name: 'Rooms' }));
    await user.click(await screen.findByRole('button', { name: 'Add room' }));
    const roomForm = await screen.findByRole('dialog');
    await user.type(within(roomForm).getByLabelText(/Room number/), '101');
    await user.type(within(roomForm).getByLabelText('Floor'), '1');
    await user.click(within(roomForm).getByRole('button', { name: 'Add room' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await user.click(screen.getByRole('button', { name: 'List' }));
    expect(await screen.findByRole('cell', { name: '101' })).toBeInTheDocument();

    // An enrollment code, shown once.
    await user.click(screen.getByRole('tab', { name: 'Enrollment codes' }));
    await user.click(await screen.findByRole('button', { name: 'New code' }));
    const codeForm = await screen.findByRole('dialog');
    await user.type(within(codeForm).getByLabelText('Label'), 'Lobby install');
    await user.click(within(codeForm).getByRole('button', { name: 'Create code' }));
    const shown = (await screen.findByTestId('enrollment-code')).textContent!;
    expect(shown).toMatch(/^[A-Z0-9]{5}-[A-Z0-9]{5}$/);

    // A TV enrolls with it, and the hotel's TV tab lists it.
    await enrollTv(shown);
    await user.click(await screen.findByRole('tab', { name: /^TVs/ }));
    expect((await screen.findAllByText(/50HFL5114U/)).length).toBeGreaterThan(0);
  });

  it('refuses a duplicate hotel code and says why', async () => {
    const { user } = await signIn('/fleet/hotels');
    const code = `D${Date.now().toString(36).slice(-5)}`.toUpperCase();
    for (const attempt of [1, 2]) {
      await user.click(await screen.findByRole('button', { name: 'New hotel' }));
      const form = await screen.findByRole('dialog', { name: 'New hotel' });
      await user.type(within(form).getByLabelText('Hotel name'), unique(`Twin ${attempt}`));
      await user.type(within(form).getByLabelText(/^Code/), code);
      await user.click(within(form).getByRole('button', { name: 'Create hotel' }));
      if (attempt === 1) {
        await screen.findByRole('heading', { name: /^Twin 1/ });
        navigate('/fleet/hotels');
      } else {
        expect(await within(form).findByRole('alert')).toHaveTextContent('A hotel with this code already exists');
      }
    }
  });
});
