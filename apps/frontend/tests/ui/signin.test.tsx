import { describe, expect, it } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import { renderApp, signIn } from './harness';
import { UI_TEST_ADMIN } from './server';

describe('sign-in', () => {
  it('refuses a wrong password and stays on the sign-in page', async () => {
    const { user } = renderApp('/');
    await user.type(await screen.findByLabelText('Email'), UI_TEST_ADMIN.email);
    await user.type(screen.getByLabelText('Password', { selector: 'input' }), 'not-the-password');
    await user.click(screen.getByRole('button', { name: /sign in/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/invalid|incorrect|wrong/i);
    expect(window.location.pathname).toBe('/login');
  });

  it('signs in, lands on the dashboard and shows the navigation for an administrator', async () => {
    await signIn('/');
    await waitFor(() => expect(window.location.pathname).toBe('/dashboard'));
    const nav = await screen.findByRole('navigation', { name: 'Main' });
    for (const item of ['Dashboard', 'Hotels', 'TV fleet', 'Users', 'System status']) expect(within(nav).getByText(item)).toBeInTheDocument();
  });
});
