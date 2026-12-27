// Owners only: who can sign in, and what each person may do.
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { accountApi, type Person, type Role } from "../api/account";
import { Dropdown } from "../components/Dropdown";
import { Modal } from "../components/Modal";
import { Panel } from "../components/Panel";
import { SecretField } from "../components/SecretField";
import { useMe } from "../hooks/useMe";
import { formatDateTime, timeAgo } from "../lib/format";
import { ROLE_LABELS, ROLE_OPTIONS } from "../lib/roles";

type Pending = { kind: "remove" | "reset"; person: Person } | null;

export function People() {
  const me = useMe();
  const [people, setPeople] = useState<Person[]>();
  const [error, setError] = useState<string | null>(null);
  const [username, setUsername] = useState("");
  const [role, setRole] = useState<Role>("viewer");
  const [pending, setPending] = useState<Pending>(null);
  const [busy, setBusy] = useState(false);
  const [secret, setSecret] = useState<{ username: string; password: string } | null>(null);

  const refresh = useCallback(() => accountApi.people().then(setPeople), []);
  useEffect(() => {
    refresh().catch((err: Error) => setError(err.message));
  }, [refresh]);

  // Runs one change, then shows the list as the server has it, whether or not the change worked.
  async function run(change: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    try {
      await change();
    } catch (err) {
      setError((err as Error).message);
    }
    await refresh().catch((err: Error) => setError(err.message));
    setPending(null);
    setBusy(false);
  }

  function add(event: FormEvent) {
    event.preventDefault();
    run(async () => {
      const { password } = await accountApi.addPerson(username, role);
      setSecret({ username, password });
      setUsername("");
    });
  }

  function confirm({ kind, person }: NonNullable<Pending>) {
    run(async () => {
      if (kind === "remove") await accountApi.removePerson(person.id);
      else setSecret({ username: person.username, ...(await accountApi.resetPassword(person.id)) });
    });
  }

  return (
    <>
      <Panel title="People">
        {error && (
          <div className="banner" role="alert">
            {error}
          </div>
        )}
        <form className="rotate-bar" onSubmit={add}>
          <input
            className="search"
            aria-label="New person's username"
            placeholder="Username"
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            pattern="[A-Za-z0-9._\-]{1,64}"
            title="Letters, numbers, dots, dashes and underscores"
            required
            value={username}
            onChange={(e) => setUsername(e.target.value)}
          />
          <Dropdown label="New person's permission level" options={ROLE_OPTIONS} value={role} onChange={setRole} />
          <button type="submit" className="btn" disabled={busy}>
            Add person
          </button>
        </form>
        <dl className="role-notes">
          <dt>Owner</dt>
          <dd>Everything, including this screen</dd>
          <dt>Admin</dt>
          <dd>Sees everything and can manage a game&apos;s keys</dd>
          <dt>Viewer</dt>
          <dd>Can look, but not change anything</dd>
        </dl>
        {!people ? (
          !error && <div className="skeleton skeleton-short" />
        ) : (
          <ul className="feed people">
            {people.map((p) => (
              <li key={p.id}>
                <span className="avatar" aria-hidden>
                  {p.username.slice(0, 2).toUpperCase()}
                </span>
                <div className="feed-body">
                  <div className="feed-who">
                    {p.username} {p.id === me?.id && <span className="muted">(you)</span>}
                  </div>
                  <div className="muted feed-detail" title={p.lastSignInAt ? formatDateTime(p.lastSignInAt) : undefined}>
                    {p.lastSignInAt ? `Signed in ${timeAgo(p.lastSignInAt)}` : "Never signed in"}
                  </div>
                </div>
                <div className="people-actions">
                  {p.id === me?.id ? (
                    <span className="muted">{ROLE_LABELS[p.role]}</span>
                  ) : (
                    <>
                      <Dropdown
                        label={`${p.username}'s permission level`}
                        options={ROLE_OPTIONS}
                        value={p.role}
                        disabled={busy}
                        onChange={(next) => run(() => accountApi.setRole(p.id, next))}
                      />
                      <button type="button" className="btn-ghost btn-small" onClick={() => setPending({ kind: "reset", person: p })}>
                        Reset password
                      </button>
                      <button type="button" className="btn-ghost btn-small btn-ghost-danger" onClick={() => setPending({ kind: "remove", person: p })}>
                        Remove
                      </button>
                    </>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </Panel>

      {pending && (
        <Modal
          title={pending.kind === "remove" ? `Remove ${pending.person.username}?` : `Reset ${pending.person.username}'s password?`}
          tone="danger"
          onClose={() => setPending(null)}
          actions={
            <>
              <button type="button" className="btn-ghost" onClick={() => setPending(null)} disabled={busy}>
                Cancel
              </button>
              <button type="button" className="btn btn-danger" onClick={() => confirm(pending)} disabled={busy}>
                {pending.kind === "remove" ? "Remove" : "Reset"}
              </button>
            </>
          }
        >
          <p>
            {pending.kind === "remove"
              ? "They're signed out right away and can't sign in again."
              : "They're signed out right away, and you get a new password to give them."}
          </p>
        </Modal>
      )}

      {secret && !pending && (
        <Modal
          title={`${secret.username}'s password`}
          onClose={() => setSecret(null)}
          dismissible={false}
          actions={
            <button type="button" className="btn" onClick={() => setSecret(null)}>
              Done
            </button>
          }
        >
          <p>
            Copy it now and send it to them privately. <strong>It&apos;s only shown once.</strong> They can change it after signing in.
          </p>
          <SecretField value={secret.password} label="New password" />
        </Modal>
      )}
    </>
  );
}
