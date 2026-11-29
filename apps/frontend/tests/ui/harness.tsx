import { expect } from 'vitest';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { CommandMessage, CommandResultMessage, DeviceRegistrationResponse } from '@hle/shared';
import { AdminClient } from '../../../backend/scripts/lib/admin-client';
import { connectTv as connectSharedTv, hotelWithTvs, newUser as createUser, unique } from '../../../backend/scripts/lib/fixtures';
import { announceTv, deviceGet, pollPairing, registerTv } from '../../../backend/scripts/lib/tv-client';
import { AppRoot, createQueryClient } from '../../src/AppRoot';
import { UI_TEST_ADMIN, UI_TEST_ORIGIN } from './server';

/** Renders the whole web admin at `path`, talking to the real test API server. */
export function renderApp(path: string) {
  window.history.pushState({}, '', path);
  const user = userEvent.setup();
  const queryClient = createQueryClient();
  const view = render(<AppRoot queryClient={queryClient} />);
  return { user, queryClient, ...view };
}

/**
 * Opens the web admin at `path`, signing in through the sign-in page as `who` (the administrator by
 * default) when it asks, signing out first if another user is signed in. Within a test file the session
 * carries over, as it does in a browser tab.
 */
export async function signIn(path = '/', who: { email: string; password: string } = UI_TEST_ADMIN) {
  const app = renderApp(path);
  await waitFor(() => expect(screen.queryByLabelText('Loading')).not.toBeInTheDocument(), { timeout: 15_000 });
  if (window.location.pathname !== '/login' && signedInAs !== who.email) {
    // Signed in as someone else earlier in this file: sign out first, as a person would.
    await app.user.click(await screen.findByRole('button', { name: 'Account menu' }));
    await app.user.click(await screen.findByRole('menuitem', { name: /sign out/i }));
    await waitFor(() => expect(window.location.pathname).toBe('/login'));
  }
  if (window.location.pathname === '/login') {
    await app.user.type(await screen.findByLabelText('Email'), who.email);
    await app.user.type(screen.getByLabelText('Password', { selector: 'input' }), who.password);
    await app.user.click(screen.getByRole('button', { name: /sign in/i }));
    // Signing in goes to where the user was headed, or to their home page.
    await waitFor(() => expect(window.location.pathname).not.toBe('/login'), { timeout: 15_000 });
    signedInAs = who.email;
  }
  if (window.location.pathname !== new URL(path, UI_TEST_ORIGIN).pathname) navigate(path);
  return app;
}

/** Who the session in this test file belongs to. A test that signs in by hand through the page tells signedInAsUser. */
let signedInAs: string | null = null;
export const signedInAsUser = (email: string | null) => {
  signedInAs = email;
};

/** Moves the rendered app to another address, as following a link would. */
export function navigate(path: string) {
  act(() => {
    window.history.pushState({}, '', path);
    window.dispatchEvent(new PopStateEvent('popstate'));
  });
}

let admin: Promise<AdminClient> | null = null;
/** The administrator's API client, signed in once per test file; never shares the page's session. */
export const adminClient = () => (admin ??= AdminClient.signIn(UI_TEST_ORIGIN, UI_TEST_ADMIN.email, UI_TEST_ADMIN.password));

/** Calls the API directly as the administrator, to set up data a test needs that another page creates. */
export const adminApi = async <T = unknown>(method: string, url: string, body?: unknown): Promise<T> => (await adminClient()).request<T>(method, url, body);

export { unique };
export type TestTv = DeviceRegistrationResponse;

/** Enrolls a TV with an enrollment code through the launcher's registration API (a Philips 50HFL5114U). */
export const enrollTv = (code: string) => registerTv(UI_TEST_ORIGIN, code, unique('ui-tv').replace(' ', '-'), 0);

/** A freshly installed TV (a Philips 50HFL5114U) that announces itself and waits to be added; `poll` asks whether it was. */
export async function newWaitingTv(ipAddress?: string) {
  const pending = await announceTv(UI_TEST_ORIGIN, unique('waiting-tv').replace(' ', '-'), 0, ipAddress);
  return { pending, poll: () => pollPairing(UI_TEST_ORIGIN, pending) };
}

/** Calls the device API as an enrolled TV, the way the launcher does. */
export const tvGet = <T = unknown>(tv: TestTv, url: string): Promise<T> => deviceGet<T>(UI_TEST_ORIGIN, tv, url);

/** A new hotel with one enrolled TV, for tests about what reaches TVs. */
export async function hotelWithTv(name = unique('Test Hotel')) {
  const { hotel, tvs } = await hotelWithTvs(await adminClient(), 1, name);
  return { hotel, tv: tvs[0]! };
}

/** A new user with the given system role, for tests that change their own account. */
export const newUser = async (roleName: string, extra: Record<string, unknown> = {}) => createUser(await adminClient(), roleName, extra);

/** Connects a TV over the device socket like the launcher; see the shared fixtures. */
export const connectTv = (tv: TestTv, answer?: (cmd: CommandMessage) => CommandResultMessage) => connectSharedTv(UI_TEST_ORIGIN, tv, answer);
