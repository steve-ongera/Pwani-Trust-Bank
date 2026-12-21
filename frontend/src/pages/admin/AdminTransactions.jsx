import { useState } from "react";
import { admin } from "../../services/api";
import { Alert, Empty, fmtDate, fmtKES, Loading, PageHeader, Pager, StatusBadge, useFetch } from "../../components/ui";

export default function AdminTransactions() {
  const [f, setF] = useState({ type: "", status: "", search: "", page: 1 });
  const [q, setQ] = useState("");
  const [note, setNote] = useState(null);
  const { data, error, loading, reload } = useFetch(() => admin.transactions.list(f), [f]);
  const change = (k) => (e) => setF({ ...f, [k]: e.target.value, page: 1 });

  const remove = async (t) => {
    if (!window.confirm(`Delete failed transaction ${t.reference}?`)) return;
    try { await admin.transactions.remove(t.slug); reload(); } catch (e) { setNote({ kind: "error", text: e.detail }); }
  };
  const expire = async () => { const r = await admin.transactions.expireStale(); setNote({ kind: "ok", text: `${r.expired} stuck transaction(s) marked failed.` }); reload(); };

  return (
    <div className="stack">
      <PageHeader title="Transactions" sub="Completed transactions are permanent records"><button className="btn btn-outline" onClick={expire}>Fail stuck pending</button></PageHeader>
      {note && <Alert kind={note.kind}>{note.text}</Alert>}
      <section className="panel">
        <form className="filters" onSubmit={(e) => { e.preventDefault(); setF({ ...f, search: q, page: 1 }); }}>
          <select className="select" aria-label="Type" value={f.type} onChange={change("type")}><option value="">All types</option><option value="TRANSFER">Transfers</option><option value="DEPOSIT">Deposits</option><option value="WITHDRAWAL">Withdrawals</option><option value="REVERSAL">Reversals</option></select>
          <select className="select" aria-label="Status" value={f.status} onChange={change("status")}><option value="">Any status</option><option value="COMPLETED">Completed</option><option value="PENDING">Pending</option><option value="FAILED">Failed</option><option value="REVERSED">Reversed</option></select>
          <input className="input" placeholder="Receipt code" value={q} onChange={(e) => setQ(e.target.value)} />
          <button className="btn btn-outline">Search</button>
        </form>
        {loading && !data ? <Loading /> : error ? <div className="panel-body"><Alert kind="error">{error.detail}</Alert></div>
          : data.results.length === 0 ? <Empty icon="journal-text" title="No transactions found" />
          : <div className="table-wrap"><table>
              <thead><tr><th>Receipt</th><th>Type</th><th>From</th><th>To</th><th className="right">Amount</th><th>Status</th><th>Date</th><th /></tr></thead>
              <tbody>{data.results.map((t) => (
                <tr key={t.slug}>
                  <td className="num"><b>{t.reference}</b></td>
                  <td>{t.type.charAt(0) + t.type.slice(1).toLowerCase()}</td>
                  <td>{t.sender_name || "-"}</td><td>{t.receiver_name || "-"}</td>
                  <td className="right num">{fmtKES(t.amount)}</td>
                  <td><StatusBadge status={t.status} />{t.failure_reason && <div className="muted small">{t.failure_reason}</div>}</td>
                  <td className="muted small">{fmtDate(t.created_at)}</td>
                  <td>{t.status === "FAILED" && <button className="btn btn-ghost btn-sm" onClick={() => remove(t)}>Delete</button>}</td>
                </tr>))}</tbody>
            </table></div>}
        {data && <Pager page={f.page} count={data.count} onPage={(page) => setF({ ...f, page })} />}
      </section>
    </div>
  );
}
