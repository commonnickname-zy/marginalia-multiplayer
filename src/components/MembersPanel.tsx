import { useCallback, useEffect, useRef, useState } from 'react';
import { LIMITS, exportFilename, type MemberOverview } from '../../shared/api';
import { AuthorName } from './AuthorName';
import type { ApiClient } from '../api/client';
import { describeError } from '../errors';
import { downloadJson } from '../library/download';
import { Button } from './Button';
import { ErrorMessage } from './ErrorMessage';
import { IconButton } from './IconButton';
import { downloadIcon, inviteIcon, keyIcon } from './icons';
import { accessLinkUrl } from '../app/invitationLink';

const describe = (cause: unknown) =>
  describeError(cause, 'Something went wrong. Please try again.');

export interface MembersPanelProps {
  api: ApiClient;
  /** The signed-in owner; they cannot revoke themselves. */
  selfId: string;
  /** Saves the export on this device. Replaceable so tests need no browser download. */
  download?: (filename: string, data: unknown) => void;
}

interface NewLink {
  url: string;
  expiresAt: string;
}

/** A link's secret exists only in the reply that made it; the server keeps just its hash. */
function LinkField({ id, label, link }: { id: string; label: string; link: NewLink }) {
  const inputRef = useRef<HTMLInputElement>(null);
  // Brings it into view in a long list, selected and ready to copy.
  useEffect(() => inputRef.current?.focus(), [link.url]);
  return (
    <div className="members__invite">
      <label htmlFor={id}>{label} (shown only now)</label>
      <input
        ref={inputRef}
        id={id}
        className="text-input"
        readOnly
        value={link.url}
        onFocus={(event) => event.currentTarget.select()}
      />
      <p className="muted">Expires {new Date(link.expiresAt).toLocaleString()}.</p>
    </div>
  );
}

/** Owner-only: issue one-use links, revoke members and download a backup. */
export function MembersPanel({ api, selfId, download = downloadJson }: MembersPanelProps) {
  const [members, setMembers] = useState<MemberOverview[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [invite, setInvite] = useState<NewLink | null>(null);
  const [signIn, setSignIn] = useState<(NewLink & { memberId: string }) | null>(null);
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
      const { token, expiresAt } = await api.createInvitation();
      setInvite({ url: accessLinkUrl({ kind: 'invite', token }), expiresAt });
    } catch (cause) {
      setError(describe(cause));
    } finally {
      setBusy(false);
    }
  };

  const createSignInLink = async (memberId: string) => {
    setBusy(true);
    setError(null);
    try {
      const { token, expiresAt } = await api.createSignInLink(memberId);
      setSignIn({ memberId, url: accessLinkUrl({ kind: 'signin', token }), expiresAt });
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
      setSignIn((link) => (link?.memberId === member.id ? null : link));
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
      {error && <ErrorMessage text={error} />}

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
      {invite && <LinkField id="invite-url" label="Invitation link" link={invite} />}

      <h3>Back up the library</h3>
      <p className="muted">
        Downloads a JSON file with members, book details and every shared note and reply. Pictures
        in notes are listed but not included. It never contains EPUB files, invitation links or
        sign-in secrets.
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
      <p className="muted">
        Someone who signed out, or has a new device, needs a sign-in link. It brings back their name
        and notes, works once and expires in {LIMITS.signInLinkHours} hours. Whoever opens it is
        signed in as them, so send it privately. A new link cancels their last one.
      </p>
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
              {!member.revokedAt && (
                <span className="members__actions">
                  {confirming === member.id ? (
                    <>
                      <Button disabled={busy} onClick={() => void revoke(member)}>
                        Confirm: revoke {member.pseudonym}
                      </Button>
                      <Button variant="quiet" onClick={() => setConfirming(null)}>
                        Cancel
                      </Button>
                    </>
                  ) : (
                    <>
                      <IconButton
                        icon={keyIcon}
                        label={`Create sign-in link for ${member.pseudonym}`}
                        data-tooltip="Create sign-in link"
                        disabled={busy}
                        onClick={() => void createSignInLink(member.id)}
                      />
                      {member.id !== selfId && (
                        <Button variant="quiet" onClick={() => setConfirming(member.id)}>
                          Revoke {member.pseudonym}
                        </Button>
                      )}
                    </>
                  )}
                </span>
              )}
              {signIn?.memberId === member.id && (
                <LinkField
                  id="sign-in-url"
                  label={`Sign-in link for ${member.pseudonym}`}
                  link={signIn}
                />
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
