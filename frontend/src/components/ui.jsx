//src/components/ui.jsx
import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";

export const fmtKES = (n) =>
  `KES ${Number(n || 0).toLocaleString("en-KE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
export const fmtDate = (d) =>
  d ? new Date(d).toLocaleString("en-KE", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "";

/** Run an async loader, track loading/error, expose reload(). */
export function useFetch(fn, deps = []) {
  const [state, setState] = useState({ data: null, error: null, loading: true });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const load = useCallback(async () => {
    setState((s) => ({ ...s, loading: true }));
    try { setState({ data: await fn(), error: null, loading: false }); }
    catch (error) { setState({ data: null, error, loading: false }); }
  }, deps);
  useEffect(() => { load(); }, [load]);
  return { ...state, reload: load };
}

export const fieldError = (err, name) => {
  const v = err?.data?.[name];
  return Array.isArray(v) ? v[0] : typeof v === "string" ? v : null;
};

export function Icon({ name }) { return <i className={`bi bi-${name}`} aria-hidden="true" />; }
export function Spinner() { return <span className="spinner" role="status" aria-label="Loading" />; }
export function Loading() { return <div className="center"><Spinner /></div>; }

export function Alert({ kind = "info", children }) {
  const icons = { error: "exclamation-octagon", warn: "exclamation-triangle", ok: "check-circle", info: "info-circle" };
  return <div className={`alert ${kind}`} role={kind === "error" ? "alert" : "status"}><Icon name={icons[kind]} /><div>{children}</div></div>;
}

export function Empty({ icon = "inbox", title, children }) {
  return <div className="empty"><Icon name={icon} /><b>{title}</b><div>{children}</div></div>;
}

export function PageHeader({ title, sub, children }) {
  return (
    <div className="page-head">
      <div><h1>{title}</h1>{sub && <p>{sub}</p>}</div>
      <div className="row wrap">{children}</div>
    </div>
  );
}

export function StatusBadge({ status }) {
  const icons = { COMPLETED: "check2", PENDING: "hourglass-split", FAILED: "x-lg", REVERSED: "arrow-counterclockwise", ACTIVE: "check2", FROZEN: "snow", APPROVED: "check2", REJECTED: "x-lg" };
  const label = status.charAt(0) + status.slice(1).toLowerCase();
  return <span className={`badge b-${status.toLowerCase()}`}><Icon name={icons[status] || "circle"} />{label}</span>;
}

export function Pager({ page, count, size = 20, onPage }) {
  const pages = Math.max(1, Math.ceil(count / size));
  if (count <= size) return null;
  return (
    <div className="pager">
      <span className="muted small">Page {page} of {pages} ({count} records)</span>
      <div className="row">
        <button className="btn btn-outline btn-sm" disabled={page <= 1} onClick={() => onPage(page - 1)}>Previous</button>
        <button className="btn btn-outline btn-sm" disabled={page >= pages} onClick={() => onPage(page + 1)}>Next</button>
      </div>
    </div>
  );
}

export function Modal({ title, onClose, children, footer }) {
  useEffect(() => {
    const onKey = (e) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" role="dialog" aria-modal="true" aria-label={title}>
        <div className="modal-head"><h3>{title}</h3><button className="icon-btn" onClick={onClose} aria-label="Close"><Icon name="x-lg" /></button></div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
    </div>
  );
}

export function Field({ label, error, hint, children, id }) {
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {children}
      {error ? <span className="err">{error}</span> : hint ? <span className="hint">{hint}</span> : null}
    </div>
  );
}

/** One line in the ledger. `to` makes it a link (slug-based, never a numeric id). */
export function TxRow({ tx, to }) {
  const outgoing = tx.direction ? tx.direction === "OUT" : tx.type === "WITHDRAWAL";
  const incoming = tx.direction ? tx.direction === "IN" : tx.type === "DEPOSIT";
  let icon = "arrow-left-right", title = tx.description || "Transfer";
  if (tx.type === "DEPOSIT") { icon = "box-arrow-in-down"; title = "Deposit"; }
  else if (tx.type === "WITHDRAWAL") { icon = "box-arrow-up"; title = "Withdrawal"; }
  else if (tx.type === "REVERSAL") { icon = "arrow-counterclockwise"; title = `Reversal of ${tx.reverses_reference}`; }
  else if (tx.direction === "IN") { icon = "arrow-down-left"; title = `Received from ${tx.sender_name}`; }
  else if (tx.direction === "OUT") { icon = "arrow-up-right"; title = `Sent to ${tx.receiver_name}`; }
  else title = `${tx.sender_name} to ${tx.receiver_name}`;
  const done = tx.status === "COMPLETED" || tx.status === "REVERSED";
  const body = (
    <>
      <span className="tx-icon"><Icon name={icon} /></span>
      <div>
        <div><b>{title}</b> {tx.status !== "COMPLETED" && <StatusBadge status={tx.status} />}</div>
        <div className="muted small">{tx.reference} on {fmtDate(tx.created_at)}</div>
      </div>
      <div className={`amt ${incoming && done ? "in" : ""} ${tx.status === "FAILED" ? "off" : ""}`}>
        {incoming ? "+" : outgoing ? "-" : ""}{fmtKES(tx.amount)}
      </div>
    </>
  );
  return <li>{to ? <Link to={to}>{body}</Link> : <div>{body}</div>}</li>;
}
