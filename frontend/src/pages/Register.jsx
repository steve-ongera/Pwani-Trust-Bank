import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { Alert, Field, fieldError, Spinner } from "../components/ui";
import { AuthArt } from "./Login";

export default function Register() {
  const { register } = useAuth();
  const nav = useNavigate();
  const [f, setF] = useState({ first_name: "", last_name: "", username: "", email: "", phone: "", password: "", pin: "" });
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
  const input = (k, label, extra = {}, hint) => (
    <Field label={label} id={k} error={fieldError(error, k)} hint={hint}>
      <input id={k} className={`input ${fieldError(error, k) ? "has-error" : ""}`} value={f[k]} onChange={set(k)} required={k !== "phone"} {...extra} />
    </Field>
  );

  return (
    <div className="auth-shell">
      <AuthArt />
      <div className="auth-form">
        <form onSubmit={submit}>
          <div><h1>Open an account</h1><p className="muted">Your account number is created as soon as you finish.</p></div>
          {error && !Object.keys(error.data || {}).some((k) => k in f) && <Alert kind="error">{error.detail}</Alert>}
          <div className="form-grid">
            {input("first_name", "First name")}
            {input("last_name", "Last name")}
          </div>
          {input("username", "Username", { autoComplete: "username" })}
          {input("email", "Email", { type: "email" })}
          {input("phone", "Phone (optional)", { type: "tel" })}
          {input("password", "Password", { type: "password", autoComplete: "new-password" }, "At least 8 characters, not too common.")}
          {input("pin", "Transaction PIN", { type: "password", inputMode: "numeric", maxLength: 4 }, "4 digits. You enter it to send or withdraw money.")}
          <button className="btn btn-block" disabled={busy}>{busy ? <Spinner /> : "Create account"}</button>
          <p className="muted">Already have an account? <Link to="/login">Log in</Link></p>
        </form>
      </div>
    </div>
  );
}
