import { useState } from "react";
import { admin } from "../../services/api";
import { Alert, Empty, Field, fieldError, Loading, Modal, PageHeader, Pager, Spinner, StatusBadge, useFetch } from "../../components/ui";

const BLANK = { username: "", email: "", first_name: "", last_name: "", phone: "", role: "CUSTOMER", is_active: true, password: "", pin: "" };

function UserForm({ user, onClose, onSaved }) {
  const [f, setF] = useState(user ? { ...BLANK, ...user, password: "", pin: "" } : BLANK);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.type === "checkbox" ? e.target.checked : e.target.value });
  const save = async (e) => {
    e.preventDefault(); setBusy(true); setError(null);
    const body = { username: f.username, email: f.email, first_name: f.first_name, last_name: f.last_name, phone: f.phone, role: f.role, is_active: f.is_active };
    if (f.password) body.password = f.password;
    if (f.pin) body.pin = f.pin;
    try { user ? await admin.users.update(user.slug, body) : await admin.users.create(body); onSaved(); }
    catch (err) { setError(err); setBusy(false); }
  };
  const input = (k, label, extra = {}) => (
    <Field label={label} id={k} error={fieldError(error, k)}><input id={k} className="input" value={f[k]} onChange={set(k)} {...extra} /></Field>
  );
  return (
    <Modal title={user ? `Edit ${user.username}` : "Add user"} onClose={onClose}
      footer={<><button className="btn btn-outline" onClick={onClose}>Cancel</button><button className="btn" form="user-form" disabled={busy}>{busy ? <Spinner /> : "Save changes"}</button></>}>
      <form id="user-form" className="stack" onSubmit={save}>
        {error && !Object.keys(error.data || {}).some((k) => k in f) && <Alert kind="error">{error.detail}</Alert>}
        <div className="form-grid">{input("first_name", "First name", { required: true })}{input("last_name", "Last name", { required: true })}</div>
        {input("username", "Username", { required: true })}
        {input("email", "Email", { type: "email", required: true })}
        {input("phone", "Phone")}
        <Field label="Role" id="role"><select id="role" className="select" value={f.role} onChange={set("role")} disabled={!!user}><option value="CUSTOMER">Customer</option><option value="ADMIN">Admin</option></select></Field>
        {input("password", user ? "New password (leave blank to keep)" : "Password", { type: "password", required: !user, autoComplete: "new-password" })}
        {f.role === "CUSTOMER" && input("pin", user ? "New PIN (leave blank to keep)" : "Transaction PIN", { type: "password", inputMode: "numeric", maxLength: 4 })}
        <label className="row"><input type="checkbox" checked={f.is_active} onChange={set("is_active")} /> Active (can log in)</label>
      </form>
    </Modal>
  );
}

export default function AdminUsers() {
  const [f, setF] = useState({ role: "", search: "", page: 1 });
  const [q, setQ] = useState("");
  const [editing, setEditing] = useState(null); // null | "new" | user
  const [note, setNote] = useState(null);
  const { data, error, loading, reload } = useFetch(() => admin.users.list(f), [f]);

  const remove = async (u) => {
    if (!window.confirm(`Delete ${u.username}? Users with history are deactivated instead.`)) return;
    try { const r = await admin.users.remove(u.slug); setNote({ kind: "ok", text: r?.detail || `${u.username} deleted.` }); reload(); }
    catch (e) { setNote({ kind: "error", text: e.detail }); }
  };

  return (
    <div className="stack">
      <PageHeader title="Users" sub="Customers and staff"><button className="btn" onClick={() => setEditing("new")}>Add user</button></PageHeader>
      {note && <Alert kind={note.kind}>{note.text}</Alert>}
      <section className="panel">
        <form className="filters" onSubmit={(e) => { e.preventDefault(); setF({ ...f, search: q, page: 1 }); }}>
          <select className="select" aria-label="Role" value={f.role} onChange={(e) => setF({ ...f, role: e.target.value, page: 1 })}>
            <option value="">All roles</option><option value="CUSTOMER">Customers</option><option value="ADMIN">Admins</option>
          </select>
          <input className="input" placeholder="Name, username, email or account number" value={q} onChange={(e) => setQ(e.target.value)} style={{ minWidth: 280 }} />
          <button className="btn btn-outline">Search</button>
        </form>
        {loading && !data ? <Loading /> : error ? <div className="panel-body"><Alert kind="error">{error.detail}</Alert></div>
          : data.results.length === 0 ? <Empty icon="people" title="No users found">Try a different search.</Empty>
          : <div className="table-wrap"><table>
              <thead><tr><th>Name</th><th>Username</th><th>Role</th><th>Account</th><th>Login</th><th /></tr></thead>
              <tbody>{data.results.map((u) => (
                <tr key={u.slug}>
                  <td><b>{`${u.first_name} ${u.last_name}`.trim() || "-"}</b><div className="muted small">{u.email}</div></td>
                  <td>{u.username}</td>
                  <td><span className={`badge b-${u.role.toLowerCase()}`}>{u.role.charAt(0) + u.role.slice(1).toLowerCase()}</span></td>
                  <td className="num">{u.account?.account_number || "-"}</td>
                  <td><StatusBadge status={u.is_active ? "ACTIVE" : "FROZEN"} /></td>
                  <td className="right"><button className="btn btn-ghost btn-sm" onClick={() => setEditing(u)}>Edit</button><button className="btn btn-ghost btn-sm" onClick={() => remove(u)}>Delete</button></td>
                </tr>))}</tbody>
            </table></div>}
        {data && <Pager page={f.page} count={data.count} onPage={(page) => setF({ ...f, page })} />}
      </section>
      {editing && <UserForm user={editing === "new" ? null : editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); setNote({ kind: "ok", text: "User saved." }); reload(); }} />}
    </div>
  );
}
