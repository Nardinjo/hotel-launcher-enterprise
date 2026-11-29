import { describe, expect, it } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import { NAVIGATION } from '../../src/utils/navigation';
import { signIn } from './harness';

const pages = NAVIGATION.flatMap((s) => s.items);

describe('every page in the navigation', () => {
  it.each(pages.map((p) => [p.label, p.path] as const))('%s opens from the navigation and loads its data without an error', async (label, path) => {
    const { user } = await signIn('/account');
    const nav = await screen.findByRole('navigation', { name: 'Main' });
    await user.click(within(nav).getByText(label));
    await waitFor(() => expect(window.location.pathname).toBe(path));
    // Its own heading (the page loaded on demand) and no loading or error left once data arrives.
    const heading = await screen.findByRole('heading', { level: 1 });
    expect(heading.textContent).not.toBe('');
    await waitFor(() => expect(screen.queryByLabelText('Loading page')).not.toBeInTheDocument());
    // Spinners have no value; bars that show a value (occupancy, storage) are content.
    await waitFor(() => expect(screen.queryAllByRole('progressbar').filter((p) => !p.hasAttribute('aria-valuenow'))).toHaveLength(0));
    const errors = screen.queryAllByRole('alert').filter((a) => a.className.includes('Error'));
    expect(errors.map((e) => e.textContent)).toEqual([]);
  });
});
