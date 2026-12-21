//src/pages/Login.jsx
import { useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { Alert, Icon, Spinner } from "../components/ui";
import logo from "../assets/Equity_Bank_Logo.png";

export default function Login() {
  const { login } = useAuth();
  const nav = useNavigate();
  const location = useLocation();
  const [form, setForm] = useState({ username: "", password: "" });
  const [show, setShow] = useState(false);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const set = (key) => (e) => setForm({ ...form, [key]: e.target.value });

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
    <main className="login-page">
        <form className="login-card" onSubmit={submit}>
          <img className="login-logo" src={logo} alt="Equity Bank" />
          <div><h1>Log in</h1><p className="muted">Use your Pwani Trust username.</p></div>
          {error && <Alert kind="error">{error}</Alert>}
          <div className="float">
            <Icon name="person" />
            <input id="u" placeholder=" " autoComplete="username" autoCapitalize="none" required value={form.username} onChange={set("username")} />
            <label htmlFor="u">Username</label>
          </div>
          <div className="float">
            <Icon name="lock" />
            <input id="p" placeholder=" " type={show ? "text" : "password"} autoComplete="current-password" required value={form.password} onChange={set("password")} />
            <label htmlFor="p">Password</label>
            <button type="button" className="icon-btn" onClick={() => setShow(!show)} aria-label={show ? "Hide password" : "Show password"}><Icon name={show ? "eye-slash" : "eye"} /></button>
          </div>
          <button className="btn btn-block" disabled={busy}>{busy ? <Spinner /> : "Log in"}</button>
          <p className="muted">New here? <Link to="/register">Open an account</Link></p>
        </form>
    </main>
  );
}