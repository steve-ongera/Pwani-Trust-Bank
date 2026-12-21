//src/pages/Register.jsx
import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { Alert, fieldError, Icon, Spinner } from "../components/ui";
import logo from "../assets/Equity_Bank_Logo.png";

export default function Register() {
  const { register } = useAuth();
  const nav = useNavigate();
  const [f, setF] = useState({ first_name: "", last_name: "", username: "", email: "", phone: "", password: "", pin: "" });
  const [show, setShow] = useState(false);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: k === "pin" ? e.target.value.replace(/\D/g, "").slice(0, 4) : e.target.value });

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true); setError(null);
    try { await register(f); nav("/dashboard", { replace: true }); }
    catch (err) { setError(err); }
    finally { setBusy(false); }
  };

  const input = (k, label, icon, extra = {}, hint) => {
    const err = fieldError(error, k);
    const isPassword = k === "password";
    return (
      <div>
        <div className="float">
          <Icon name={icon} />
          <input id={k} placeholder=" " className={err ? "has-error" : ""} value={f[k]} onChange={set(k)} required={k !== "phone"} {...extra}
            type={isPassword && show ? "text" : extra.type || "text"} />
          <label htmlFor={k}>{label}</label>
          {isPassword && (
            <button type="button" className="icon-btn" onClick={() => setShow(!show)} aria-label={show ? "Hide password" : "Show password"}><Icon name={show ? "eye-slash" : "eye"} /></button>
          )}
        </div>
        {err ? <span className="err">{err}</span> : hint && <span className="hint">{hint}</span>}
      </div>
    );
  };

  return (
    <main className="login-page">
      <form className="login-card wide" onSubmit={submit}>
        <img className="login-logo" src={logo} alt="Equity Bank" />
        <div><h1>Open an account</h1><p className="muted">Your account number is created as soon as you finish.</p></div>
        {error && !Object.keys(error.data || {}).some((k) => k in f) && <Alert kind="error">{error.detail}</Alert>}
        <div className="form-grid">
          {input("first_name", "First name", "person", { autoComplete: "given-name" })}
          {input("last_name", "Last name", "person", { autoComplete: "family-name" })}
        </div>
        {input("username", "Username", "at", { autoComplete: "username", autoCapitalize: "none" })}
        {input("email", "Email", "envelope", { type: "email", autoComplete: "email" })}
        {input("phone", "Phone (optional)", "telephone", { type: "tel", autoComplete: "tel" })}
        {input("password", "Password", "lock", { type: "password", autoComplete: "new-password" }, "At least 8 characters, not too common.")}
        {input("pin", "Transaction PIN", "shield-lock", { type: "password", inputMode: "numeric", maxLength: 4, autoComplete: "off" }, "4 digits. You enter it to send or withdraw money.")}
        <button className="btn btn-block" disabled={busy}>{busy ? <Spinner /> : "Create account"}</button>
        <p className="muted">Already have an account? <Link to="/login">Log in</Link></p>
      </form>
    </main>
  );
}