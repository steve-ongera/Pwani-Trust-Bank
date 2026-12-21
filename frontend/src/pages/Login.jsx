import { useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { Alert, Field, Icon, Spinner } from "../components/ui";

export function AuthArt() {
  return (
    <div className="auth-art">
      <div className="brand" style={{ padding: 0 }}><Icon name="bank2" /> Pwani Trust</div>
      <div>
        <h1>Banking you can trace, from coast to counter.</h1>
        <p>Every transfer is recorded, confirmed and traceable with a receipt code you can quote.</p>
      </div>
      <span className="small" style={{ color: "#e2bcc7" }}>Pwani Trust Bank, a learning project in banking software.</span>
    </div>
  );
}

export default function Login() {
  const { login } = useAuth();
  const nav = useNavigate();
  const location = useLocation();
  const [form, setForm] = useState({ username: "", password: "" });
  const [show, setShow] = useState(false);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true); setError(null);
    try {
      const user = await login(form.username.trim(), form.password);
      nav(location.state?.from?.pathname || (user.role === "ADMIN" ? "/admin" : "/dashboard"), { replace: true });
    } catch (err) {
      setError(err.status === 401 ? "Wrong username or password." : err.detail);
    } finally { setBusy(false); }
  };

  return (
    <div className="auth-shell">
      <AuthArt />
      <div className="auth-form">
        <form onSubmit={submit}>
          <div><h1>Log in</h1><p className="muted">Use your Pwani Trust username.</p></div>
          {error && <Alert kind="error">{error}</Alert>}
          <Field label="Username" id="u"><input id="u" className="input" autoComplete="username" required autoFocus value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} /></Field>
          <Field label="Password" id="p">
            <div className="row" style={{ gap: 6 }}>
              <input id="p" className="input" type={show ? "text" : "password"} autoComplete="current-password" required value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
              <button type="button" className="icon-btn" onClick={() => setShow(!show)} aria-label={show ? "Hide password" : "Show password"}><Icon name={show ? "eye-slash" : "eye"} /></button>
            </div>
          </Field>
          <button className="btn btn-block" disabled={busy}>{busy ? <Spinner /> : "Log in"}</button>
          <p className="muted">New here? <Link to="/register">Open an account</Link></p>
        </form>
      </div>
    </div>
  );
}
