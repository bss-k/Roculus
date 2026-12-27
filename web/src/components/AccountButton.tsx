// Your initials in the top bar: opens a dialog to change your password or sign out.
import { useState, type FormEvent } from "react";
import { accountApi, type Me } from "../api/account";
import { ROLE_LABELS } from "../lib/roles";
import { Modal } from "./Modal";

const MIN_PASSWORD_LENGTH = 12; // api/src/lib/passwords.ts

export function AccountButton({ me }: { me: Me }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="account-button" aria-label={`Your account: ${me.username}`} title={me.username} onClick={() => setOpen(true)}>
        <span className="avatar account-avatar" aria-hidden>
          {me.username.slice(0, 2).toUpperCase()}
        </span>
      </button>
      {open && <AccountDialog me={me} onClose={() => setOpen(false)} />}
    </>
  );
}

function AccountDialog({ me, onClose }: { me: Me; onClose: () => void }) {
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  async function changePassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const element = event.currentTarget;
    const form = new FormData(element);
    setBusy(true);
    setMessage(null);
    try {
      await accountApi.changePassword(String(form.get("current")), String(form.get("next")));
      element.reset();
      setMessage({ ok: true, text: "Password changed. Other browsers are signed out." });
    } catch (err) {
      setMessage({ ok: false, text: (err as Error).message });
    } finally {
      setBusy(false);
    }
  }

  async function signOut() {
    try {
      await accountApi.signOut();
      location.reload(); // signed out, the server answers with the login page
    } catch (err) {
      setMessage({ ok: false, text: (err as Error).message });
    }
  }

  return (
    <Modal
      title={me.username}
      onClose={onClose}
      actions={
        <>
          <button type="button" className="btn-ghost" onClick={onClose}>
            Close
          </button>
          <button type="button" className="btn-ghost" onClick={signOut}>
            Sign out
          </button>
        </>
      }
    >
      <p className="muted">{ROLE_LABELS[me.role]}</p>
      <form className="account-form" onSubmit={changePassword}>
        <input type="hidden" name="username" autoComplete="username" value={me.username} readOnly />
        <label className="field">
          Current password
          <input className="search" name="current" type="password" autoComplete="current-password" required />
        </label>
        <label className="field">
          New password (at least {MIN_PASSWORD_LENGTH} characters)
          <input className="search" name="next" type="password" autoComplete="new-password" minLength={MIN_PASSWORD_LENGTH} required />
        </label>
        {message && (
          <p className={message.ok ? "muted" : "error-text"} role={message.ok ? "status" : "alert"}>
            {message.text}
          </p>
        )}
        <button type="submit" className="btn" disabled={busy}>
          {busy ? "Changing…" : "Change password"}
        </button>
      </form>
    </Modal>
  );
}
