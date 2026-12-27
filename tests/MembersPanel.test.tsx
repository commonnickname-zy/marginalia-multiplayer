import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '../src/api/client';
import { MembersPanel } from '../src/components/MembersPanel';
import { fakeApi } from './fakeReader';

const members = [
  {
    id: 'owner-1',
    pseudonym: 'Hostess',
    role: 'owner' as const,
    createdAt: '2030-01-01T00:00:00Z',
  },
  { id: 'm-1', pseudonym: 'Heron', role: 'member' as const, createdAt: '2030-01-02T00:00:00Z' },
  {
    id: 'm-2',
    pseudonym: '<b>mallory</b>',
    role: 'member' as const,
    createdAt: '2030-01-03T00:00:00Z',
    revokedAt: '2030-01-04T00:00:00Z',
  },
];

function setup() {
  const api = fakeApi();
  api.listMembers.mockResolvedValue(members);
  const download = vi.fn();
  render(<MembersPanel api={api} selfId="owner-1" download={download} />);
  return { api, download, user: userEvent.setup() };
}

describe('MembersPanel', () => {
  it('lists members as plain text, marking revoked ones', async () => {
    setup();
    expect(await screen.findByText('Heron')).toBeInTheDocument();
    expect(screen.getByText('<b>mallory</b>')).toBeInTheDocument();
    expect(document.querySelector('.members b')).toBeNull();
    expect(screen.getByText(/revoked/)).toBeInTheDocument();
  });

  it('offers revoke only for other, active members', async () => {
    setup();
    await screen.findByText('Heron');
    expect(screen.getByRole('button', { name: 'Revoke Heron' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Revoke Hostess/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Revoke <b>/ })).not.toBeInTheDocument();
  });

  it('asks for confirmation before revoking, then reloads the list', async () => {
    const { api, user } = setup();
    await user.click(await screen.findByRole('button', { name: 'Revoke Heron' }));
    expect(api.revokeMember).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(api.revokeMember).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'Revoke Heron' }));
    await user.click(screen.getByRole('button', { name: 'Confirm: revoke Heron' }));
    expect(api.revokeMember).toHaveBeenCalledExactlyOnceWith('m-1');
    expect(api.listMembers).toHaveBeenCalledTimes(2);
  });

  it('shows a new invitation link once, built from this origin and a fragment', async () => {
    const { api, user } = setup();
    await user.click(await screen.findByRole('button', { name: 'Create invitation link' }));
    const field = await screen.findByLabelText(/Invitation link/);
    expect(field).toHaveValue(`${window.location.origin}/join#invite=${'T'.repeat(43)}`);
    expect(api.createInvitation).toHaveBeenCalledOnce();
    expect(within(document.body).queryAllByDisplayValue(/invite=/)).toHaveLength(1);
  });

  it('makes a sign-in link for any active member, the owner too', async () => {
    const { api, user } = setup();
    await user.click(await screen.findByRole('button', { name: 'Create sign-in link for Heron' }));
    const field = await screen.findByLabelText(/Sign-in link for Heron/);
    expect(field).toHaveValue(`${window.location.origin}/join#signin=${'S'.repeat(43)}`);
    expect(field.closest('li')).toHaveTextContent('Heron');
    expect(api.createSignInLink).toHaveBeenCalledExactlyOnceWith('m-1');

    await user.click(screen.getByRole('button', { name: 'Create sign-in link for Hostess' }));
    expect(await screen.findByLabelText(/Sign-in link for Hostess/)).toBeInTheDocument();
    expect(api.createSignInLink).toHaveBeenLastCalledWith('owner-1');
    expect(screen.queryByRole('button', { name: /sign-in link for <b>/ })).toBeNull();
  });

  it('makes a member an owner only after saying what that means', async () => {
    const { api, user } = setup();
    await user.click(await screen.findByRole('button', { name: 'Make Heron an owner' }));
    const question = screen.getByRole('group', { name: 'Role of Heron' });
    expect(question).toHaveTextContent('sign in as anyone');
    await user.click(within(question).getByRole('button', { name: 'Cancel' }));
    expect(api.setRole).not.toHaveBeenCalled();

    api.listMembers.mockResolvedValue(members.map((m) => ({ ...m, role: 'owner' as const })));
    await user.click(screen.getByRole('button', { name: 'Make Heron an owner' }));
    await user.click(screen.getByRole('button', { name: 'Yes, make owner' }));
    expect(api.setRole).toHaveBeenCalledExactlyOnceWith('m-1', 'owner');

    await user.click(await screen.findByRole('button', { name: 'Make Heron an ordinary member' }));
    await user.click(screen.getByRole('button', { name: 'Yes, make member' }));
    expect(api.setRole).toHaveBeenLastCalledWith('m-1', 'member');
    // Not for oneself, nor for someone revoked.
    expect(screen.queryByRole('button', { name: /Make (Hostess|<b>)/ })).toBeNull();
  });

  it('puts away the sign-in link of a member who is then revoked', async () => {
    const { user } = setup();
    await user.click(await screen.findByRole('button', { name: 'Create sign-in link for Heron' }));
    await screen.findByLabelText(/Sign-in link for Heron/);
    await user.click(screen.getByRole('button', { name: 'Revoke Heron' }));
    await user.click(screen.getByRole('button', { name: 'Confirm: revoke Heron' }));
    await waitFor(() => expect(screen.queryByLabelText(/Sign-in link for Heron/)).toBeNull());
  });

  it('reports failures without losing the list', async () => {
    const { api, user } = setup();
    api.createInvitation.mockRejectedValueOnce(new ApiError(403, 'forbidden', 'Owners only.'));
    await user.click(await screen.findByRole('button', { name: 'Create invitation link' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Owners only.');
    expect(screen.getByText('Heron')).toBeInTheDocument();
  });

  it('downloads the library export under a dated name and says it is private', async () => {
    const { api, download, user } = setup();
    await user.click(await screen.findByRole('button', { name: 'Download export' }));
    expect(api.exportLibrary).toHaveBeenCalledOnce();
    expect(download).toHaveBeenCalledOnce();
    const [filename, data] = download.mock.calls[0] as [string, { format: string }];
    expect(filename).toMatch(/^marginalia-export-\d{4}-\d{2}-\d{2}\.json$/);
    expect(data.format).toBe('marginalia-multiplayer-export');
    expect(await screen.findByRole('status')).toHaveTextContent(/keep it private/);
  });

  it('shows the server’s message when an export or invitation is rate limited', async () => {
    const { api, download, user } = setup();
    const limited = new ApiError(
      429,
      'rate_limited',
      'Too many requests. Try again in 30 seconds.',
    );
    api.exportLibrary.mockRejectedValueOnce(limited);
    await user.click(await screen.findByRole('button', { name: 'Download export' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Try again in 30 seconds');
    expect(download).not.toHaveBeenCalled();
    expect(screen.getByText('Heron')).toBeInTheDocument();
  });
});
