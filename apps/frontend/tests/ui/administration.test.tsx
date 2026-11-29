import { describe, expect, it } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import { hotelWithTv, navigate, signedInAsUser, signIn, unique } from './harness';
import { UI_TEST_ORIGIN } from './server';

const apiWithKey = (key: string, url: string, init: RequestInit = {}) =>
  fetch(`${UI_TEST_ORIGIN}/api/v1${url}`, { ...init, headers: { 'x-api-key': key, 'content-type': 'application/json', ...init.headers } });

describe('administration', () => {
  it('makes an API key for one hotel that can read but not change, shown once, then revokes it', async () => {
    const { hotel } = await hotelWithTv(unique('Key Hotel'));
    const { hotel: other } = await hotelWithTv(unique('Unkeyed Hotel'));
    const name = unique('Opera PMS');
    const { user } = await signIn('/admin/api-keys');

    await user.click(await screen.findByRole('button', { name: 'New API key' }));
    const dialog = await screen.findByRole('dialog', { name: 'New API key' });
    await user.type(within(dialog).getByLabelText(/^Name/), name);
    await user.click(within(dialog).getByLabelText('Selected hotels'));
    await user.click(within(dialog).getByRole('combobox', { name: 'Hotels' }));
    await user.click(await screen.findByRole('option', { name: hotel.name }));
    await user.click(await within(dialog).findByLabelText(/View hotels/));
    await user.click(within(dialog).getByRole('button', { name: 'Create key' }));

    const shown = await screen.findByRole('dialog', { name: 'Copy the key now' });
    const key = within(shown).getByLabelText('API key').textContent!;
    await user.click(within(shown).getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(await screen.findByText(name)).toBeInTheDocument();

    // It acts within what it was given, on the real API.
    const hotels = (await (await apiWithKey(key, '/hotels')).json()) as { data: { id: string }[] };
    expect(hotels.data.map((h) => h.id)).toEqual([hotel.id]);
    expect((await apiWithKey(key, `/hotels/${other.id}`)).status).toBe(404);
    expect((await apiWithKey(key, `/hotels/${hotel.id}`, { method: 'PATCH', body: JSON.stringify({ city: 'Rome' }) })).status).toBe(403);

    // Revoked, it stops working at once.
    const row = screen.getByText(name).closest('tr')!;
    await user.click(within(row).getByRole('button', { name: 'Revoke' }));
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: /revoke/i }));
    await waitFor(async () => expect((await apiWithKey(key, '/hotels')).status).toBe(401));
  });

  it('renames the platform in system settings, and the sign-in page shows the new name', async () => {
    const platform = unique('Grand Group TV');
    const { user } = await signIn('/admin/settings');
    const field = await screen.findByLabelText(/^Platform name/);
    await user.clear(field);
    await user.type(field, platform);
    await user.click(screen.getByRole('button', { name: 'Save settings' }));
    expect(await screen.findByText(/saved/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Account menu' }));
    await user.click(await screen.findByRole('menuitem', { name: /sign out/i }));
    signedInAsUser(null);
    await screen.findByLabelText('Email');
    expect((await screen.findAllByText(platform)).length).toBeGreaterThan(0);
  });

  it('backs up the database now, with a note, and lists the backup with its size', async () => {
    const note = unique('Before the Rome hotels');
    const { user } = await signIn('/admin/backups');
    await user.click(await screen.findByRole('button', { name: 'Back up now' }));
    const dialog = await screen.findByRole('dialog', { name: 'Back up now' });
    await user.type(within(dialog).getByLabelText('Note'), note);
    await user.click(within(dialog).getByRole('button', { name: 'Back up' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument(), { timeout: 30_000 });
    const row = (await screen.findByText(note)).closest('tr')!;
    expect(within(row).getByText(/\d+(\.\d+)? (KB|MB)/)).toBeInTheDocument();
    expect(within(row).getByRole('button', { name: 'Download' })).toBeInTheDocument();
  });

  it('keeps a tamper-evident audit log of what was done in the web admin, and checks it on request', async () => {
    const { user } = await signIn('/admin/audit');
    expect((await screen.findAllByText(/hotel create/i)).length).toBeGreaterThan(0);
    navigate('/admin/security');
    await user.click(await screen.findByRole('button', { name: 'Check now' }));
    expect(await screen.findByText(/^Intact: [\d,]+ entries checked, none changed or removed\.$/)).toBeInTheDocument();
  });
});
