import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { apiKeyStatus, passwordPolicyErrors, passwordPolicyText, type Backup } from '@hle/shared';
import { RestoreDialog } from '../src/pages/admin/BackupDialogs';

const backup: Backup = {
  id: 'b1', fileName: 'hle-backup.json.gz', kind: 'manual', note: '', sizeBytes: 2048, tables: 40, rows: 900,
  databaseClient: 'sqlite', schemaVersion: '20261129000016_administration.ts', restorable: true, createdBy: 'Leo', createdAt: '2026-11-29T08:00:00.000Z',
};

describe('configured password rule', () => {
  it('checks the configured minimum length', () => {
    expect(passwordPolicyErrors('Abcdefgh1234', 12)).toEqual([]);
    expect(passwordPolicyErrors('Abcdefgh1234', 16)).toHaveLength(1);
    expect(passwordPolicyText(16)).toMatch(/^At least 16 characters/);
  });
});

describe('API key status', () => {
  const now = new Date('2026-11-29T12:00:00Z');
  it('is revoked before expired, and active without an expiry', () => {
    expect(apiKeyStatus({ revokedAt: '2026-11-01T00:00:00Z', expiresAt: '2026-11-02T00:00:00Z' }, now)).toBe('revoked');
    expect(apiKeyStatus({ revokedAt: null, expiresAt: '2026-11-29T12:00:00Z' }, now)).toBe('expired');
    expect(apiKeyStatus({ revokedAt: null, expiresAt: null }, now)).toBe('active');
  });
});

describe('RestoreDialog', () => {
  it('only restores once the confirmation word is typed', async () => {
    render(
      <QueryClientProvider client={new QueryClient()}>
        <RestoreDialog backup={backup} onClose={() => undefined} />
      </QueryClientProvider>,
    );
    const button = screen.getByRole('button', { name: 'Restore database' });
    expect(button).toBeDisabled();
    await userEvent.type(screen.getByLabelText(/Type RESTORE to confirm/), 'restor');
    expect(button).toBeDisabled();
    await userEvent.type(screen.getByLabelText(/Type RESTORE to confirm/), 'e');
    expect(button).toBeEnabled();
  });
});
