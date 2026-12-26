import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../src/api/client';
import { Root } from '../src/app/Root';
import {
  FakeReader,
  MemoryNoteRepository,
  fakeApi,
  memoryLibrary,
  ownerMe,
  readerMe,
} from './fakeReader';

const TOKEN = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQ'; // 43 base64url characters

function renderRoot(api = fakeApi()) {
  const user = userEvent.setup();
  render(
    <Root
      api={api}
      createReader={() => new FakeReader()}
      noteRepository={new MemoryNoteRepository()}
      library={memoryLibrary()}
    />,
  );
  return { user, api };
}

const go = (path: string) => window.history.replaceState(null, '', path);

describe('Root', () => {
  beforeEach(() => {
    go('/');
    localStorage.clear();
  });
  afterEach(() => go('/'));

  it('shows the app to a member with a valid session', async () => {
    const { api } = renderRoot();
    expect(await screen.findByTestId('account-pseudonym')).toHaveTextContent('Reader One');
    expect(api.me).toHaveBeenCalledOnce();
  });

  it('shows an invitation-required screen, and no shelf, without a session', async () => {
    const api = fakeApi();
    api.me.mockRejectedValue(new ApiError(401, 'unauthenticated', 'Sign in required.'));
    renderRoot(api);
    expect(await screen.findByText(/need an invitation link/)).toBeInTheDocument();
    expect(screen.queryByLabelText('EPUB file')).not.toBeInTheDocument();
    expect(api.listBooks).not.toHaveBeenCalled();
  });

  it('can retry when the server cannot be reached', async () => {
    const api = fakeApi();
    api.me.mockRejectedValueOnce(new ApiError(0, 'network', 'Could not reach the server.'));
    const { user } = renderRoot(api);
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not reach the server.');
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByTestId('account-pseudonym')).toBeInTheDocument();
  });

  describe('when the server cannot be reached on opening', () => {
    const unreachable = () => new ApiError(0, 'network', 'Could not reach the server.');
    /** Signs in once with a working server, then closes the app. */
    const visitOnce = async () => {
      const visit = renderRoot();
      await screen.findByTestId('account-pseudonym');
      cleanup();
      return visit;
    };

    it('still opens for the member last signed in here', async () => {
      await visitOnce();
      const api = fakeApi();
      api.me.mockRejectedValue(unreachable());
      renderRoot(api);
      expect(await screen.findByTestId('account-pseudonym')).toHaveTextContent('Reader One');
    });

    it('asks again rather than guessing when nobody was signed in', async () => {
      const api = fakeApi();
      api.me.mockRejectedValue(unreachable());
      renderRoot(api);
      expect(await screen.findByRole('button', { name: 'Try again' })).toBeInTheDocument();
    });

    it('forgets the member once the server ends the session', async () => {
      await visitOnce();
      const refused = fakeApi();
      refused.me.mockRejectedValue(new ApiError(401, 'unauthenticated', 'Sign in required.'));
      renderRoot(refused);
      await screen.findByText(/need an invitation link/);
      cleanup();

      const api = fakeApi();
      api.me.mockRejectedValue(unreachable());
      renderRoot(api);
      expect(await screen.findByRole('button', { name: 'Try again' })).toBeInTheDocument();
    });

    it('forgets the member on signing out', async () => {
      const { user } = renderRoot();
      await user.click(await screen.findByRole('button', { name: 'Sign out' }));
      await user.click(screen.getByRole('button', { name: 'Yes, sign out' }));
      await screen.findByText(/need an invitation link/);
      cleanup();

      const api = fakeApi();
      api.me.mockRejectedValue(unreachable());
      renderRoot(api);
      expect(await screen.findByRole('button', { name: 'Try again' })).toBeInTheDocument();
    });
  });

  describe('joining', () => {
    it('removes the invitation from the address bar before asking for a pseudonym', async () => {
      go(`/join#invite=${TOKEN}`);
      renderRoot();
      expect(await screen.findByLabelText('Pseudonym')).toBeInTheDocument();
      await waitFor(() => expect(window.location.hash).toBe(''));
      expect(window.location.pathname).toBe('/join');
    });

    it('redeems the invitation with the chosen pseudonym and enters the app', async () => {
      go(`/join#invite=${TOKEN}`);
      const api = fakeApi();
      const { user } = renderRoot(api);
      await user.type(await screen.findByLabelText('Pseudonym'), '  Night   Heron ');
      await user.click(screen.getByRole('button', { name: 'Join' }));

      await waitFor(() =>
        expect(api.redeemInvitation).toHaveBeenCalledExactlyOnceWith(TOKEN, 'Night Heron'),
      );
      expect(await screen.findByTestId('account-pseudonym')).toBeInTheDocument();
      expect(window.location.pathname).toBe('/');
      expect(api.me).not.toHaveBeenCalled();
    });

    it('shows the server message and stays on the form when the join is refused', async () => {
      go(`/join#invite=${TOKEN}`);
      const api = fakeApi();
      api.redeemInvitation.mockRejectedValue(
        new ApiError(409, 'pseudonym_taken', 'That pseudonym is already taken.'),
      );
      const { user } = renderRoot(api);
      await user.type(await screen.findByLabelText('Pseudonym'), 'Taken');
      await user.click(screen.getByRole('button', { name: 'Join' }));
      expect(await screen.findByRole('alert')).toHaveTextContent('already taken');
      expect(screen.getByLabelText('Pseudonym')).toHaveValue('Taken');
      expect(screen.getByRole('button', { name: 'Join' })).toBeEnabled();
    });

    it('validates the pseudonym before calling the server', async () => {
      go(`/join#invite=${TOKEN}`);
      const api = fakeApi();
      const { user } = renderRoot(api);
      await user.type(await screen.findByLabelText('Pseudonym'), 'x');
      await user.click(screen.getByRole('button', { name: 'Join' }));
      expect(await screen.findByRole('alert')).toBeInTheDocument();
      expect(api.redeemInvitation).not.toHaveBeenCalled();
    });

    it('explains a link without a usable invitation', async () => {
      go('/join#invite=short');
      renderRoot();
      expect(await screen.findByRole('alert')).toHaveTextContent(
        /does not contain a valid invitation/,
      );
      expect(screen.queryByLabelText('Pseudonym')).not.toBeInTheDocument();
    });

    it('returns to the signed-out screen after signing out, not to the join form', async () => {
      go(`/join#invite=${TOKEN}`);
      const { user } = renderRoot();
      await user.type(await screen.findByLabelText('Pseudonym'), 'Night Heron');
      await user.click(screen.getByRole('button', { name: 'Join' }));
      await user.click(await screen.findByRole('button', { name: 'Sign out' }));
      await user.click(screen.getByRole('button', { name: 'Yes, sign out' }));
      expect(await screen.findByText(/need an invitation link/)).toBeInTheDocument();
    });
  });

  describe('signing back in', () => {
    it('hides the secret and waits to be told, so that opening the link does not use it up', async () => {
      go(`/join#signin=${TOKEN}`);
      const api = fakeApi();
      const { user } = renderRoot(api);
      const button = await screen.findByRole('button', { name: 'Sign in' });
      await waitFor(() => expect(window.location.hash).toBe(''));
      expect(screen.queryByLabelText('Pseudonym')).not.toBeInTheDocument();
      expect(api.redeemSignInLink).not.toHaveBeenCalled();

      await user.click(button);
      expect(await screen.findByTestId('account-pseudonym')).toHaveTextContent('Reader One');
      expect(api.redeemSignInLink).toHaveBeenCalledExactlyOnceWith(TOKEN);
      expect(api.redeemInvitation).not.toHaveBeenCalled();
      expect(window.location.pathname).toBe('/');
    });

    it('shows why a link was refused', async () => {
      go(`/join#signin=${TOKEN}`);
      const api = fakeApi();
      api.redeemSignInLink.mockRejectedValue(
        new ApiError(400, 'invalid_invitation', 'This sign-in link is not valid.'),
      );
      const { user } = renderRoot(api);
      await user.click(await screen.findByRole('button', { name: 'Sign in' }));
      expect(await screen.findByRole('alert')).toHaveTextContent('This sign-in link is not valid.');
      expect(screen.getByRole('button', { name: 'Sign in' })).toBeEnabled();
    });
  });

  it('shows the owner their Members button', async () => {
    renderRoot(fakeApi(ownerMe));
    expect(await screen.findByRole('button', { name: 'Members' })).toBeInTheDocument();
  });

  it('drops to the signed-out screen when the server says the session has ended', async () => {
    const reply = (status: number, body: unknown) =>
      new Response(JSON.stringify(body), {
        status,
        headers: { 'Content-Type': 'application/json' },
      });
    const fetchStub = vi.fn(async (input: RequestInfo | URL) =>
      String(input) === '/api/me'
        ? reply(200, readerMe)
        : reply(401, { error: { code: 'unauthenticated', message: 'Sign in required.' } }),
    );
    vi.stubGlobal('fetch', fetchStub);
    const { localBooks, preferences, readMetadata } = memoryLibrary();
    const realShelf = { localBooks, preferences, readMetadata };
    try {
      render(
        <Root
          createReader={() => new FakeReader()}
          noteRepository={new MemoryNoteRepository()}
          library={realShelf}
        />,
      );
      // The app loads, asks for the shelf, is told the session is gone, and stops showing it.
      expect(await screen.findByText(/need an invitation link/)).toBeInTheDocument();
      expect(screen.queryByTestId('account-pseudonym')).not.toBeInTheDocument();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
