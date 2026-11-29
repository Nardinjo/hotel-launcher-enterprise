import { describe, expect, it } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import { base32Decode, timeStep, totpCode } from '../../../backend/src/security/totp';
import { newUser, signIn } from './harness';

/**
 * What an authenticator app shows for the setup key on screen, `ahead` 30-second steps from now.
 * Each step's code works once, and the server accepts the next step's code (clock drift).
 */
const authenticatorCode = (setupKey: string, ahead = 0) => totpCode(setupKey.replace(/\s/g, ''), timeStep() + ahead);

describe('my account', () => {
  it('turns on two-step sign-in with an authenticator app, then signs in with a code and once with a recovery code', async () => {
    const who = await newUser('Technician');
    const { user } = await signIn('/account', who);

    const card = (await screen.findByText('Two-step sign-in')).closest('.MuiCard-root') as HTMLElement;
    await user.click(await within(card).findByRole('button', { name: 'Set up' }));
    const setup = await screen.findByRole('dialog', { name: 'Set up two-step sign-in' });
    await user.type(within(setup).getByLabelText('Your password', { selector: 'input' }), who.password);
    await user.click(within(setup).getByRole('button', { name: 'Continue' }));
    const key = (await within(setup).findByLabelText('Setup key')).textContent!;
    expect(base32Decode(key.replace(/\s/g, ''))).toHaveLength(20);
    await user.type(within(setup).getByLabelText('6-digit code'), authenticatorCode(key));
    await user.click(within(setup).getByRole('button', { name: 'Turn on' }));

    // Recovery codes, shown once.
    expect(await within(setup).findByText(/Two-step sign-in is on/)).toBeInTheDocument();
    const codes = setup;
    const recovery = within(codes).getAllByText(/^[a-z0-9]{5}-[a-z0-9]{5}$/).map((e) => e.textContent!);
    expect(recovery).toHaveLength(10);
    await user.click(within(codes).getByRole('button', { name: 'I have saved the codes' }));
    expect(await within(card).findByRole('button', { name: 'Turn off' })).toBeInTheDocument();

    // Sign out; signing in now asks for a code. A recovery code works once.
    for (const second of [recovery[0]!, 'totp']) {
      await user.click(screen.getByRole('button', { name: 'Account menu' }));
      await user.click(await screen.findByRole('menuitem', { name: /sign out/i }));
      await user.type(await screen.findByLabelText('Email'), who.email);
      await user.type(screen.getByLabelText('Password', { selector: 'input' }), who.password);
      await user.click(screen.getByRole('button', { name: /sign in/i }));
      const code = await screen.findByLabelText('Code');
      await user.type(code, second === 'totp' ? authenticatorCode(key, 1) : second);
      await user.click(screen.getByRole('button', { name: 'Verify' }));
      await waitFor(() => expect(window.location.pathname).not.toBe('/login'));
      await screen.findByRole('navigation', { name: 'Main' });
    }
  });

  it('changes the password, and the old one stops working', async () => {
    const who = await newUser('Front Desk');
    const { user } = await signIn('/account', who);
    const current = await screen.findByLabelText('Current password', { selector: 'input' });
    const form = current.closest('form')!;
    await user.type(current, who.password);
    await user.type(within(form).getByLabelText('New password', { selector: 'input' }), 'Another-Password-2026!');
    await user.type(within(form).getByLabelText('Confirm new password', { selector: 'input' }), 'Another-Password-2026!');
    await user.click(within(form).getByRole('button', { name: 'Change password' }));
    expect(await within(form).findByRole('alert')).toHaveTextContent('Password changed. Your other sessions were signed out.');

    const old = await fetch(`${location.origin}/api/v1/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(who) });
    expect(old.status).toBe(401);
    const fresh = await fetch(`${location.origin}/api/v1/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...who, password: 'Another-Password-2026!' }) });
    expect(fresh.status).toBe(200);
  });
});
