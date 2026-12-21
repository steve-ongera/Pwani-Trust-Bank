import { useState } from "react";
import { admin } from "../../services/api";
import { Alert, fmtKES, Loading, PageHeader, TxRow, useFetch } from "../../components/ui";

export default function AdminDashboard() {
  const { data, error, loading, reload } = useFetch(() => admin.dashboard(), []);
  const [msg, setMsg] = useState(null);
  if (loading && !data) return <Loading />;
  if (error) return <Alert kind="error">{error.detail}</Alert>;
  const by = data.transactions_by_status;
  const expire = async () => { const r = await admin.transactions.expireStale(); setMsg(`${r.expired} stuck transaction(s) marked failed.`); reload(); };
  const stats = [
    ["Customers", data.total_customers],
    ["Money held by the bank", fmtKES(data.total_deposits_held)],
    ["Volume today", fmtKES(data.volume_today)],
    ["Frozen accounts", data.frozen_accounts],
    ["Reversals waiting", data.pending_reversals],
  ];
  return (
    <div className="stack">
      <PageHeader title="Overview" sub="How the bank is doing right now" />
      <section className="panel"><div className="panel-body form-grid">
        {stats.map(([k, v]) => <div key={k}><div className="muted small">{k}</div><div style={{ font: "600 24px var(--serif)" }} className="num">{v}</div></div>)}
      </div></section>
      <section className="panel">
        <div className="panel-head">
          <h2>Transactions by status</h2>
          <button className="btn btn-outline btn-sm" onClick={expire}>Fail stuck pending</button>
        </div>
        <div className="panel-body row wrap" style={{ gap: 28 }}>
          {["COMPLETED", "PENDING", "FAILED", "REVERSED"].map((s) => <div key={s}><div className="muted small">{s.charAt(0) + s.slice(1).toLowerCase()}</div><b className="num" style={{ fontSize: 20 }}>{by[s] || 0}</b></div>)}
        </div>
        {msg && <div className="panel-body" style={{ paddingTop: 0 }}><Alert kind="ok">{msg}</Alert></div>}
      </section>
      <section className="panel">
        <div className="panel-head"><h2>Latest transactions</h2></div>
        <ul className="ledger">{data.recent.map((t) => <TxRow key={t.slug} tx={t} />)}</ul>
      </section>
    </div>
  );
}
