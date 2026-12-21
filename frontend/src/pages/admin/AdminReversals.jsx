import { useState } from "react";
import { admin } from "../../services/api";
import { Alert, Empty, fmtDate, fmtKES, Loading, PageHeader, Spinner, StatusBadge, useFetch } from "../../components/ui";

function Item({ r, onDone }) {
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  const tx = r.transaction;
  const act = async (kind) => {
    setBusy(true); setMsg(null);
    try { await admin.reversals[kind](r.slug, note); onDone(); }
    catch (e) { setMsg(e.detail); setBusy(false); }
  };
  return (
    <section className="panel">
      <div className="panel-head">
        <div><b>{tx.reference}</b> <StatusBadge status={r.status} /><div className="muted small">Requested by {r.requested_by_name} on {fmtDate(r.created_at)}</div></div>
        <b className="num">{fmtKES(tx.amount)}</b>
      </div>
      <div className="panel-body stack">
        <dl className="detail-list">
          <dt>Sent from</dt><dd>{tx.sender_name} ({tx.sender_account})</dd>
          <dt>Sent to</dt><dd>{tx.receiver_name} ({tx.receiver_account})</dd>
          <dt>Reason given</dt><dd>{r.reason}</dd>
          {r.review_note && <><dt>Bank note</dt><dd>{r.review_note}</dd></>}
        </dl>
        {msg && <Alert kind="error">{msg}</Alert>}
        {r.status === "PENDING" && (
          <>
            <input className="input" placeholder="Note to the customer (optional)" value={note} onChange={(e) => setNote(e.target.value)} />
            <div className="row">
              <button className="btn" disabled={busy} onClick={() => act("approve")}>{busy ? <Spinner /> : "Approve and reverse"}</button>
              <button className="btn btn-outline" disabled={busy} onClick={() => act("reject")}>Reject</button>
            </div>
            <span className="hint">Approving moves the money back only if the recipient still has it. Otherwise it fails and nothing changes.</span>
          </>
        )}
      </div>
    </section>
  );
}

export default function AdminReversals() {
  const [status, setStatus] = useState("PENDING");
  const { data, error, loading, reload } = useFetch(() => admin.reversals.list({ status }), [status]);
  return (
    <div className="stack" style={{ maxWidth: 820 }}>
      <PageHeader title="Reversal requests" sub="Customers who sent money to the wrong account">
        <select className="select" aria-label="Status" value={status} onChange={(e) => setStatus(e.target.value)} style={{ width: 160 }}>
          <option value="PENDING">Waiting</option><option value="APPROVED">Approved</option><option value="REJECTED">Rejected</option><option value="">All</option>
        </select>
      </PageHeader>
      {loading && !data ? <Loading /> : error ? <Alert kind="error">{error.detail}</Alert>
        : data.results.length === 0 ? <div className="panel"><Empty icon="arrow-counterclockwise" title="Nothing to review" /></div>
        : data.results.map((r) => <Item key={r.slug} r={r} onDone={reload} />)}
    </div>
  );
}
