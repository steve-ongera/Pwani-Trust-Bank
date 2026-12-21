import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { bank } from "../services/api";
import { Alert, Field, fmtDate, fmtKES, Loading, PageHeader, Spinner, StatusBadge, useFetch } from "../components/ui";

export default function TransactionDetail() {
  const { slug } = useParams();
  const { data: tx, error, loading, reload } = useFetch(() => bank.transaction(slug), [slug]);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);

  if (loading && !tx) return <Loading />;
  if (error) return <Alert kind="error">{error.status === 404 ? "We could not find that transaction." : error.detail}</Alert>;

  const requestReversal = async (e) => {
    e.preventDefault();
    setBusy(true); setResult(null);
    try { await bank.requestReversal(tx.slug, reason); setResult({ kind: "ok", text: "Reversal requested. You will be notified when the bank decides." }); reload(); }
    catch (err) { setResult({ kind: "error", text: err.detail }); }
    finally { setBusy(false); }
  };
  const row = (k, v) => v ? <><dt>{k}</dt><dd>{v}</dd></> : null;

  return (
    <div className="stack" style={{ maxWidth: 720 }}>
      <PageHeader title={tx.reference} sub={fmtDate(tx.created_at)}><Link to="/transactions" className="btn btn-outline btn-sm">Back to transactions</Link></PageHeader>
      <section className="panel"><div className="panel-body">
        <dl className="detail-list">
          {row("Status", <StatusBadge status={tx.status} />)}
          {row("Type", tx.type.charAt(0) + tx.type.slice(1).toLowerCase())}
          {row("Amount", fmtKES(tx.amount))}
          {row("From", tx.sender_name && `${tx.sender_name} (${tx.sender_account})`)}
          {row("To", tx.receiver_name && `${tx.receiver_name} (${tx.receiver_account})`)}
          {row("Note", tx.description)}
          {row("Completed", fmtDate(tx.completed_at))}
          {row("Reason", tx.failure_reason)}
          {row("Reverses", tx.reverses_reference)}
        </dl>
        {tx.status === "FAILED" && <div style={{ marginTop: 16 }}><Alert kind="info">This transaction failed, so no money left your account.</Alert></div>}
        {tx.status === "PENDING" && <div style={{ marginTop: 16 }}><Alert kind="warn">Still processing. Refresh in a moment. Your money cannot be taken twice.</Alert></div>}
      </div></section>

      {tx.can_reverse && (
        <form className="panel" onSubmit={requestReversal}>
          <div className="panel-head"><h2>Sent to the wrong person?</h2></div>
          <div className="panel-body stack">
            <p className="muted" style={{ margin: 0 }}>You can ask the bank to reverse this transfer within 24 hours. It only works if the recipient still has the money.</p>
            {result && <Alert kind={result.kind}>{result.text}</Alert>}
            <Field label="What went wrong?" id="why"><textarea id="why" rows={3} required minLength={5} maxLength={255} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="I typed the wrong account number" /></Field>
            <button className="btn" disabled={busy || reason.trim().length < 5}>{busy ? <Spinner /> : "Request reversal"}</button>
          </div>
        </form>
      )}
    </div>
  );
}
