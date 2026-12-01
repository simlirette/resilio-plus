// 10 Sign in: email + password. The password is set once on the coach's PC
// (`pnpm --filter @resilio/hyrox set-password`); sign-ups are off in Supabase.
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
    <main className="signin">
      <div className="si-top">
        <div className="brand"><h1>HYROX<br />TRAINING</h1></div>
        <span className="lead">Your plan, your logs, one place. Sign in once on this phone.</span>
      </div>
      <form onSubmit={(ev) => { ev.preventDefault(); void signIn(); }}>
        <label><span>EMAIL</span>
          <input type="email" inputMode="email" autoComplete="username" aria-label="Email" value={email} onChange={(ev) => setEmail(ev.target.value)} />
        </label>
        <label><span>PASSWORD</span>
          <input type="password" autoComplete="current-password" aria-label="Password" placeholder="Your password" value={password}
            onChange={(ev) => setPassword(ev.target.value)} />
        </label>
        <button className="go" type="submit" disabled={busy || !email.trim() || !password}>{busy ? "SIGNING IN…" : "SIGN IN"}</button>
        {msg && <p className="msg" role="status">{msg}</p>}
      </form>
    </main>
  );
}
