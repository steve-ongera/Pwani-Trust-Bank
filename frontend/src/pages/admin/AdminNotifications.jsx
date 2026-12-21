import { useState } from "react";
import { admin } from "../../services/api";
import { Alert, Empty, Field, fmtDate, Loading, PageHeader, Pager, Spinner, useFetch } from "../../components/ui";

export default function AdminNotifications() {
  const [page, setPage] = useState(1);
  const { data, error, loading, reload } = useFetch(() => admin.notifications.list({ page }), [page]);
  const [f, setF] = useState({ title: "", message: "", username: "" });
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState(null);

  const send = async (e) => {
    e.preventDefault(); setBusy(true); setNote(null);
    try {
      if (f.username.trim()) {  // one customer: find their slug by username
        const found = await admin.users.list({ search: f.username.trim() });
        const user = found.results.find((u) => u.username.toLowerCase() === f.username.trim().toLowerCase());
        if (!user) throw { detail: `No user named "${f.username}".` };
        await admin.notifications.create({ user: user.slug, title: f.title, message: f.message, kind: "INFO" });
        setNote({ kind: "ok", text: `Sent to ${user.username}.` });
      } else {
        const r = await admin.notifications.broadcast({ title: f.title, message: f.message });
        setNote({ kind: "ok", text: `Sent to ${r.sent_to} customers.` });
      }
      setF({ title: "", message: "", username: "" }); reload();
    } catch (err) { setNote({ kind: "error", text: err.detail || "Could not send." }); }
    finally { setBusy(false); }
  };
  const remove = async (n) => { await admin.notifications.remove(n.slug); reload(); };

  return (
    <div className="stack">
      <PageHeader title="Announcements" sub="Send a message to one customer or to everyone" />
      <form className="panel" onSubmit={send}>
        <div className="panel-body stack">
          {note && <Alert kind={note.kind}>{note.text}</Alert>}
          <div className="form-grid">
            <Field label="Title" id="t"><input id="t" className="input" required maxLength={80} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></Field>
            <Field label="Customer username" id="u" hint="Leave empty to send to all customers"><input id="u" className="input" value={f.username} onChange={(e) => setF({ ...f, username: e.target.value })} /></Field>
          </div>
          <Field label="Message" id="m"><textarea id="m" rows={3} required maxLength={300} value={f.message} onChange={(e) => setF({ ...f, message: e.target.value })} /></Field>
          <div><button className="btn" disabled={busy}>{busy ? <Spinner /> : f.username ? "Send to customer" : "Send to everyone"}</button></div>
        </div>
      </form>
      <section className="panel">
        <div className="panel-head"><h2>Sent and system notifications</h2></div>
        {loading && !data ? <Loading /> : error ? <div className="panel-body"><Alert kind="error">{error.detail}</Alert></div>
          : data.results.length === 0 ? <Empty icon="megaphone" title="No notifications yet" />
          : <div className="table-wrap"><table>
              <thead><tr><th>Title</th><th>Message</th><th>Date</th><th /></tr></thead>
              <tbody>{data.results.map((n) => (
                <tr key={n.slug}><td><b>{n.title}</b></td><td>{n.message}</td><td className="muted small">{fmtDate(n.created_at)}</td>
                  <td className="right"><button className="btn btn-ghost btn-sm" onClick={() => remove(n)}>Delete</button></td></tr>))}</tbody>
            </table></div>}
        {data && <Pager page={page} count={data.count} onPage={setPage} />}
      </section>
    </div>
  );
}
