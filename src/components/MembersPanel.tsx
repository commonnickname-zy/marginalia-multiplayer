import { useCallback, useEffect, useState } from 'react';
import { LIMITS, exportFilename, type MemberOverview } from '../../shared/api';
import { AuthorName } from './AuthorName';
import { ApiError, type ApiClient } from '../api/client';
import { downloadJson } from '../library/download';
import { Button } from './Button';
import { IconButton } from './IconButton';
import { downloadIcon, inviteIcon } from './icons';

const describe = (cause: unknown) =>
  cause instanceof ApiError ? cause.message : 'Something went wrong. Please try again.';

export interface MembersPanelProps {
  api: ApiClient;
  /** The signed-in owner; they cannot be revoked. */
  selfId: string;
  /** Saves the export on this device. Replaceable so tests need no browser download. */
  download?: (filename: string, data: unknown) => void;
}

/** Owner-only: issue one-use invitations, revoke members and download a backup. */
export function MembersPanel({ api, selfId, download = downloadJson }: MembersPanelProps) {
  const [members, setMembers] = useState<MemberOverview[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [invite, setInvite] = useState<{ url: string; expiresAt: string } | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setMembers(await api.listMembers());
    } catch (cause) {
      setError(describe(cause));
    }
  }, [api]);

  useEffect(() => {
    void load();
  }, [load]);

  const createInvitation = async () => {
    setBusy(true);
    setError(null);
    try {
      const created = await api.createInvitation();
      // The token exists only in this response; the server keeps just its hash.
      setInvite({
        url: `${window.location.origin}/join#invite=${created.token}`,
        expiresAt: created.expiresAt,
      });
    } catch (cause) {
      setError(describe(cause));
    } finally {
      setBusy(false);
    }
  };

  const revoke = async (member: MemberOverview) => {
    setBusy(true);
    setError(null);
    try {
      await api.revokeMember(member.id);
      setConfirming(null);
      await load();
    } catch (cause) {
      setError(describe(cause));
    } finally {
      setBusy(false);
    }
  };

  const exportLibrary = async () => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const data = await api.exportLibrary();
      download(exportFilename(new Date()), data);
      setNotice("Export downloaded. It holds everyone's shared notes, so keep it private.");
    } catch (cause) {
      setError(describe(cause));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="members">
      {error && (
        <p role="alert" className="alert">
          {error}
        </p>
      )}

      <h3>Invite a friend</h3>
      <p className="muted">
        Each link works once and expires in {LIMITS.invitationDaysDefault} days. Send it privately;
        anyone holding it can join.
      </p>
      <IconButton
        icon={inviteIcon}
        label="Create invitation link"
        variant="primary"
        disabled={busy}
        onClick={() => void createInvitation()}
      />
      {invite && (
        <div className="members__invite">
          <label htmlFor="invite-url">Invitation link (shown only now)</label>
          <input
            id="invite-url"
            className="text-input"
            readOnly
            value={invite.url}
            onFocus={(event) => event.currentTarget.select()}
          />
          <p className="muted">Expires {new Date(invite.expiresAt).toLocaleString()}.</p>
        </div>
      )}

      <h3>Back up the library</h3>
      <p className="muted">
        Downloads a JSON file with members, book details and every shared note and reply. It never
        contains EPUB files, invitation links or sign-in secrets.
      </p>
      <IconButton
        icon={downloadIcon}
        label="Download export"
        variant="primary"
        disabled={busy}
        onClick={() => void exportLibrary()}
      />
      {notice && (
        <p role="status" className="muted">
          {notice}
        </p>
      )}

      <h3>Everyone</h3>
      {!members ? (
        !error && <p className="muted">Loading members…</p>
      ) : (
        <ul className="members__list">
          {members.map((member) => (
            <li key={member.id} className="members__row">
              <span>
                <strong>
                  <AuthorName
                    author={{
                      authorKey: member.id,
                      pseudonym: member.pseudonym,
                      color: member.color ?? null,
                    }}
                  />
                </strong>{' '}
                <span className="muted">
                  {member.role === 'owner' ? 'owner' : 'member'}
                  {member.revokedAt ? ', revoked' : ''}
                </span>
              </span>
              {member.id !== selfId &&
                !member.revokedAt &&
                (confirming === member.id ? (
                  <span className="members__actions">
                    <Button disabled={busy} onClick={() => void revoke(member)}>
                      Confirm: revoke {member.pseudonym}
                    </Button>
                    <Button variant="quiet" onClick={() => setConfirming(null)}>
                      Cancel
                    </Button>
                  </span>
                ) : (
                  <Button variant="quiet" onClick={() => setConfirming(member.id)}>
                    Revoke {member.pseudonym}
                  </Button>
                ))}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
