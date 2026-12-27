// The login page, shown on LOGIN_DOMAIN when no home site there has its own (HOME_UPSTREAM).
import { StrictMode, useEffect, useState, type FormEvent } from "react";
import { createRoot } from "react-dom/client";
import { accountApi } from "./api/account";
import "@fontsource-variable/plus-jakarta-sans";
import "./theme.css";

function Login() {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Already signed in: straight through.
  useEffect(() => {
    accountApi.me().then(
      (me) => me && location.replace(me.dashboardUrl),
      () => undefined, // the form still works, and says so if the server is down
    );
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError(null);
    try {
      const { dashboardUrl } = await accountApi.signIn(String(form.get("username")).trim(), String(form.get("password")));
      location.assign(dashboardUrl); // stays "Signing in…" until the panel opens
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <main className="login">
      <form className="login-card" onSubmit={submit}>
        <div className="login-brand">
          <span className="brand-mark" aria-hidden />
          Roculus
        </div>
        <h1 className="login-title">Sign in to the dashboard</h1>
        <label className="field">
          Username
          <input className="search" name="username" autoComplete="username" autoCapitalize="none" spellCheck={false} required autoFocus />
        </label>
        <label className="field">
          Password
          <input className="search" name="password" type="password" autoComplete="current-password" required />
        </label>
        {error && (
          <p className="error-text" role="alert">
            {error}
          </p>
        )}
        <button type="submit" className="btn" disabled={busy}>
          {busy ? "Signing in…" : "Sign in"}
        </button>
      </form>
    </main>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Login />
  </StrictMode>,
);
