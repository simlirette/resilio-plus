// Email + password. The password is set once on the coach's PC (`pnpm --filter @resilio/hyrox set-password`),
// so sign-in needs no email: Supabase only allows editing the email template with a custom mail server,
// and a link in Mail would log in Safari, not the installed app.
import { useState } from "react";
import { supabase } from "../lib/supabase";

const EMAIL_KEY = "hyrox-email";

export default function SignIn() {
  const [email, setEmail] = useState(() => localStorage.getItem(EMAIL_KEY) ?? "");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  async function signIn() {
    const e = email.trim();
    if (!e || !password) return;
    setBusy(true); setMsg(null);
    localStorage.setItem(EMAIL_KEY, e);
    const { error } = await supabase.auth.signInWithPassword({ email: e, password });
    setBusy(false);
    if (!error) return;
    if (!navigator.onLine) setMsg("You're offline. Connect once to sign in.");
    else if (/invalid login credentials/i.test(error.message)) setMsg("Wrong email or password.");
    else setMsg(`Could not sign in: ${error.message}`);
  }

  return (
    <main>
      <div className="mute">HYROX Training</div>
      <h1>Sign in</h1>
      <div className="card">
        <form onSubmit={(ev) => { ev.preventDefault(); void signIn(); }}>
          <label className="mute" htmlFor="email">Email</label>
          <input id="email" type="email" inputMode="email" autoComplete="username" value={email}
            onChange={(ev) => setEmail(ev.target.value)} style={{ textAlign: "left", marginTop: 6 }} />
          <label className="mute" htmlFor="password" style={{ display: "block", marginTop: 12 }}>Password</label>
          <input id="password" type="password" autoComplete="current-password" value={password}
            onChange={(ev) => setPassword(ev.target.value)} style={{ textAlign: "left", marginTop: 6 }} />
          <div className="row"><button className="btn" type="submit" disabled={busy || !email.trim() || !password}>{busy ? "Signing in…" : "Sign in"}</button></div>
        </form>
        {msg && <p className="mute" role="status">{msg}</p>}
      </div>
      <p className="mute">You stay signed in on this phone. Sign-in needs a connection once; after that the app works offline.</p>
    </main>
  );
}
