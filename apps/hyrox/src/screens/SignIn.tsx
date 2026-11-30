// Email → one-time code typed in the app (a link in Mail would log in Safari, not the installed app).
import { useState } from "react";
import { supabase } from "../lib/supabase";

const EMAIL_KEY = "hyrox-email";

export default function SignIn() {
  const [email, setEmail] = useState(() => localStorage.getItem(EMAIL_KEY) ?? "");
  const [code, setCode] = useState("");
  const [step, setStep] = useState<"email" | "code">("email");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  async function send() {
    const e = email.trim();
    if (!e) return;
    setBusy(true); setMsg(null);
    localStorage.setItem(EMAIL_KEY, e);
    const { error } = await supabase.auth.signInWithOtp({ email: e, options: { shouldCreateUser: false } });
    setBusy(false);
    if (error) setMsg(navigator.onLine ? `Could not send the code: ${error.message}` : "You're offline. Connect to sign in.");
    else { setStep("code"); setMsg(`Code sent to ${e}. Check your email.`); }
  }

  async function verify() {
    const token = code.replace(/\D/g, "");
    if (token.length < 6) return;
    setBusy(true); setMsg(null);
    const { error } = await supabase.auth.verifyOtp({ email: email.trim(), token, type: "email" });
    setBusy(false);
    if (error) setMsg(`That code didn't work: ${error.message}`);
  }

  return (
    <main>
      <div className="mute">HYROX Training</div>
      <h1>Sign in</h1>
      <div className="card">
        {step === "email" ? (
          <form onSubmit={(ev) => { ev.preventDefault(); void send(); }}>
            <label className="mute" htmlFor="email">Your email</label>
            <input id="email" type="email" inputMode="email" autoComplete="email" value={email}
              onChange={(ev) => setEmail(ev.target.value)} style={{ textAlign: "left", marginTop: 6 }} />
            <div className="row"><button className="btn" type="submit" disabled={busy}>{busy ? "Sending…" : "Send me a code"}</button></div>
          </form>
        ) : (
          <form onSubmit={(ev) => { ev.preventDefault(); void verify(); }}>
            <label className="mute" htmlFor="code">Code from the email</label>
            <input id="code" inputMode="numeric" autoComplete="one-time-code" maxLength={10} value={code}
              onChange={(ev) => setCode(ev.target.value)} className="num" style={{ fontSize: 28, letterSpacing: 4, marginTop: 6 }} />
            <div className="row"><button className="btn" type="submit" disabled={busy}>{busy ? "Checking…" : "Sign in"}</button></div>
            <div className="row">
              <button type="button" className="mini" onClick={() => { setStep("email"); setCode(""); setMsg(null); }}>Change email</button>
              <button type="button" className="mini" disabled={busy} onClick={() => void send()}>Send a new code</button>
            </div>
          </form>
        )}
        {msg && <p className="mute" role="status">{msg}</p>}
      </div>
      <p className="mute">You stay signed in on this phone. Sign-in needs a connection once; after that the app works offline.</p>
    </main>
  );
}
