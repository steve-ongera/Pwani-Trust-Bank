//src/components/MoneyFlow.jsx
import { useRef, useState } from "react";
import { bank, newKey, submitMoney, unconfirmed } from "../services/api";
import { fmtDate, fmtKES, Icon, Spinner } from "./ui";

/**
 * One hook drives deposit, withdraw and send.
 *   key    : created once per attempt, reused on every retry of that attempt
 *   phase  : idle | sending | checking | done | failed | unconfirmed
 */
export function useMoneyFlow(path) {
  const keyRef = useRef(newKey());
  const [phase, setPhase] = useState("idle");
  const [tx, setTx] = useState(null);
  const [error, setError] = useState(null);

  const submit = async (fields) => {
    setError(null);
    const key = keyRef.current;
    try {
      const done = await submitMoney(path, { ...fields, idempotency_key: key }, (p) => setPhase(p));
      unconfirmed.clear();
      setTx(done);
      setPhase("done");
    } catch (e) {
      setError(e);
      if (e.code === "unconfirmed") { unconfirmed.set({ key, path, at: Date.now() }); setPhase("unconfirmed"); }
      else { setPhase("failed"); keyRef.current = newKey(); } // definite answer: next try is a NEW attempt
    }
  };
  const recheck = async () => {
    try {
      const r = await bank.txByKey(keyRef.current);
      if (r.status === "PENDING") return;
      unconfirmed.clear();
      if (r.status === "COMPLETED") { setTx(r.transaction); setPhase("done"); }
      else { setError({ detail: r.transaction.failure_reason || "Transaction failed." }); setPhase("failed"); keyRef.current = newKey(); }
    } catch (e) {
      if (e.status === 404) { unconfirmed.clear(); setError({ detail: "The bank never received this request. No money moved." }); setPhase("failed"); keyRef.current = newKey(); }
    }
  };
  const reset = () => { keyRef.current = newKey(); setPhase("idle"); setTx(null); setError(null); };
  return { phase, tx, error, submit, recheck, reset, busy: phase === "sending" || phase === "checking" };
}

/** Shows progress, receipt, failure or "we are not sure yet". */
export function FlowStatus({ flow, onAgain, againLabel = "Make another transaction" }) {
  const { phase, tx, error } = flow;
  if (phase === "sending" || phase === "checking") {
    return (
      <div className="receipt">
        <div className="tick wait"><Spinner /></div>
        <h2 style={{ marginTop: 12 }}>{phase === "sending" ? "Sending" : "Checking what happened"}</h2>
        <p className="muted">
          {phase === "sending" ? "Please wait. Keep this page open." : "Your connection dropped. We are asking the bank whether this went through. Your money is safe and it cannot be sent twice."}
        </p>
      </div>
    );
  }
  if (phase === "done" && tx) {
    return (
      <div className="receipt">
        <div className="tick ok"><Icon name="check-lg" /></div>
        <h2 style={{ marginTop: 12 }}>{tx.reference} Confirmed</h2>
        <div className="big">{fmtKES(tx.amount)}</div>
        <dl>
          <dt>Type</dt><dd>{tx.type.charAt(0) + tx.type.slice(1).toLowerCase()}</dd>
          {tx.receiver_name && tx.direction !== "IN" && <><dt>To</dt><dd>{tx.receiver_name} ({tx.receiver_account})</dd></>}
          <dt>Date</dt><dd>{fmtDate(tx.completed_at)}</dd>
        </dl>
        <button className="btn btn-outline" style={{ marginTop: 20 }} onClick={onAgain}>{againLabel}</button>
      </div>
    );
  }
  if (phase === "unconfirmed") {
    return (
      <div className="receipt">
        <div className="tick wait"><Icon name="wifi-off" /></div>
        <h2 style={{ marginTop: 12 }}>We are not sure yet</h2>
        <p className="muted">{error?.detail} Your money is either safely with you or safely delivered. It will never be taken twice.</p>
        <button className="btn" onClick={flow.recheck}><Icon name="arrow-repeat" /> Check again</button>
      </div>
    );
  }
  if (phase === "failed") {
    return (
      <div className="receipt">
        <div className="tick bad"><Icon name="x-lg" /></div>
        <h2 style={{ marginTop: 12 }}>Not completed</h2>
        <p className="muted">{error?.detail}</p>
        <button className="btn btn-outline" onClick={flow.reset}>Try again</button>
      </div>
    );
  }
  return null;
}
