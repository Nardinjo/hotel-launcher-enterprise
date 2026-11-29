import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { PERMISSIONS, type PermissionKey } from '@hle/shared';
import { PermissionMatrix } from '../src/pages/roles/PermissionMatrix';

describe('PermissionMatrix', () => {
  it('toggles a whole group but skips permissions the editor cannot grant', async () => {
    const onChange = vi.fn();
    render(<PermissionMatrix catalog={PERMISSIONS} value={[]} onChange={onChange} grantable={(k: PermissionKey) => k !== 'users.delete'} />);
    await userEvent.click(screen.getByRole('checkbox', { name: 'Users' }));
    expect(onChange).toHaveBeenCalledWith(['users.create', 'users.read', 'users.update']);
    expect(screen.getByRole('checkbox', { name: /Delete users/ })).toBeDisabled();
  });

  it('shows a partially selected group as indeterminate', () => {
    render(<PermissionMatrix catalog={PERMISSIONS} value={['audit.read']} onChange={() => undefined} grantable={() => true} />);
    expect(screen.getByRole('checkbox', { name: /^Audit log$/ })).toHaveAttribute('data-indeterminate', 'true');
  });
});
