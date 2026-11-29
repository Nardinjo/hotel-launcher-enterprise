import { describe, expect, it } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import { adminApi, navigate, signedInAsUser, signIn, unique } from './harness';

describe('users and access', () => {
  it('creates a front-desk user for one hotel, who then sees only that hotel and cannot change it', async () => {
    const mine = await adminApi<{ id: string; name: string }>('POST', '/hotels', { name: unique('Cliff Inn'), code: `C${Date.now().toString(36).slice(-6)}`.toUpperCase(), timezone: 'Europe/Rome' });
    const other = await adminApi<{ id: string; name: string }>('POST', '/hotels', { name: unique('Other Inn'), code: `O${Date.now().toString(36).slice(-6)}`.toUpperCase(), timezone: 'Europe/Rome' });
    const email = `${unique('desk').replace(' ', '.')}@hotel.test`;
    const password = 'Desk-Password-2026!';

    const { user } = await signIn('/admin/users');
    await user.click(await screen.findByRole('button', { name: 'New user' }));
    const form = await screen.findByRole('dialog', { name: 'New user' });
    await user.type(within(form).getByLabelText('Full name'), 'Frank Desk');
    await user.type(within(form).getByLabelText('Email'), email);
    await user.click(within(form).getByLabelText('Roles'));
    await user.click(await screen.findByRole('option', { name: 'Front Desk' }));
    await user.click(within(form).getByLabelText('Selected hotels'));
    await user.click(within(form).getByLabelText('Hotels'));
    await user.click(await screen.findByRole('option', { name: mine.name }));
    await user.type(within(form).getByLabelText('Initial password', { selector: 'input' }), password);
    await user.click(within(form).getByLabelText('Require a new password at first sign-in'));
    await user.click(within(form).getByRole('button', { name: 'Create user' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    const row = (await screen.findByText(email)).closest('tr')!;
    expect(within(row).getByText('Frank Desk')).toBeInTheDocument();

    // Sign out, and in again as the new user.
    await user.click(screen.getByRole('button', { name: 'Account menu' }));
    await user.click(await screen.findByRole('menuitem', { name: /sign out/i }));
    await screen.findByLabelText('Email');
    await user.type(screen.getByLabelText('Email'), email);
    await user.type(screen.getByLabelText('Password', { selector: 'input' }), password);
    await user.click(screen.getByRole('button', { name: /sign in/i }));
    signedInAsUser(email);

    // Front desk: no administration in the navigation, no way to add hotels, and only their hotel.
    const nav = await screen.findByRole('navigation', { name: 'Main' });
    expect(within(nav).queryByText('Users')).not.toBeInTheDocument();
    expect(within(nav).queryByText('System settings')).not.toBeInTheDocument();
    await user.click(within(nav).getByText('Hotels'));
    expect(await screen.findByText(mine.name)).toBeInTheDocument();
    expect(screen.queryByText(other.name)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'New hotel' })).not.toBeInTheDocument();

    await user.click(screen.getByText(mine.name));
    expect(await screen.findByRole('heading', { name: mine.name })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Edit' })).not.toBeInTheDocument();

    // Another hotel's page, opened by its address, is refused by the server, not just hidden.
    navigate(`/fleet/hotels/${other.id}`);
    expect(await screen.findByText(/not found|no access|not allowed/i)).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: other.name })).not.toBeInTheDocument();
  });
});
