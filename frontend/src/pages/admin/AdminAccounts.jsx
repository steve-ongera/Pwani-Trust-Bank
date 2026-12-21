import { useRef, useState } from "react";
import { admin, newKey, submitMoney } from "../../services/api";
import { Alert, Empty, Field, fmtKES, Loading, Modal, PageHeader, Pager, Spinner, StatusBadge, TxRow, useFetch } from "../../components/ui";

function MoneyModal({ account, kind, onClose, onDone }) {
  const key = useRef(newKey());  // one key per opened dialog, so a double-click cannot post twice
  const [amount, setAmount] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const submit = async (e) => {
    e.preventDefault(); setBusy(true); setError(null);
    try {
      await submitMoney(`/admin/accounts/${account.slug}/${kind}/`, { amount: Number(amount).toFixed(2), description: `Staff ${kind}`, idempotency_key: key.current });
      onDone(`${kind === "deposit" ? "Deposited" : "Withdrew"} ${fmtKES(amount)} for ${account.owner_name}.`);
    } catch (err) { setError(err); setBusy(false); if (err.code !== "unconfirmed") key.current = newKey(); }
  };
  return (
    <Modal title={`${kind === "deposit" ? "Deposit to" : "Withdraw from"} ${account.owner_name}`} onClose={onClose}
      footer={<><button className="btn btn-outline" onClick={onClose}>Cancel</button><button className="btn" form="money-form" disabled={busy || !(Number(amount) >= 1)}>{busy ? <Spinner /> : "Confirm"}</button></>}>
      <form id="money-form" className="stack" onSubmit={submit}>
        <div className="muted">Balance {fmtKES(account.balance)}. Account {account.account_number}.</div>
        {error && <Alert kind="error">{error.detail}</Alert>}
        <Field label="Amount (KES)" id="amt"><input id="amt" className="input num" type="number" min="1" step="0.01" autoFocus value={amount} onChange={(e) => setAmount(e.target.value)} /></Field>
      </form>
    </Modal>
  );
}

function Statement({ account, onClose }) {
  const { data, loading } = useFetch(() => admin.accounts.statement(account.slug), [account.slug]);
  return (
    <Modal title={`Statement: ${account.owner_name}`} onClose={onClose}>
      {loading ? <Loading /> : data.results.length === 0 ? <Empty title="No transactions" /> : <ul className="ledger" style={{ margin: "0 -20px" }}>{data.results.map((t) => <TxRow key={t.slug} tx={t} />)}</ul>}
    </Modal>
  );
}

export default function AdminAccounts() {
  const [f, setF] = useState({ search: "", page: 1 });
  const [q, setQ] = useState("");
  const [dialog, setDialog] = useState(null); // {type, account}
  const [note, setNote] = useState(null);
  const { data, error, loading, reload } = useFetch(() => admin.accounts.list(f), [f]);

  const toggle = async (a) => {
    const status = a.status === "ACTIVE" ? "FROZEN" : "ACTIVE";
    try { await admin.accounts.update(a.slug, { status }); setNote({ kind: "ok", text: `Account ${a.account_number} is now ${status.toLowerCase()}.` }); reload(); }
    catch (e) { setNote({ kind: "error", text: e.detail }); }
  };
  const remove = async (a) => {
    if (!window.confirm(`Delete account ${a.account_number}?`)) return;
    try { await admin.accounts.remove(a.slug); setNote({ kind: "ok", text: "Account deleted." }); reload(); }
    catch (e) { setNote({ kind: "error", text: e.detail }); }
  };
  const done = (text) => { setDialog(null); setNote({ kind: "ok", text }); reload(); };

  return (
    <div className="stack">
      <PageHeader title="Accounts" sub="Balances change only through deposits, withdrawals and reversals" />
      {note && <Alert kind={note.kind}>{note.text}</Alert>}
      <section className="panel">
        <form className="filters" onSubmit={(e) => { e.preventDefault(); setF({ search: q, page: 1 }); }}>
          <input className="input" placeholder="Account number or name" value={q} onChange={(e) => setQ(e.target.value)} style={{ minWidth: 280 }} />
          <button className="btn btn-outline">Search</button>
        </form>
        {loading && !data ? <Loading /> : error ? <div className="panel-body"><Alert kind="error">{error.detail}</Alert></div>
          : data.results.length === 0 ? <Empty icon="bank" title="No accounts found" />
          : <div className="table-wrap"><table>
              <thead><tr><th>Holder</th><th>Account</th><th className="right">Balance</th><th>Status</th><th /></tr></thead>
              <tbody>{data.results.map((a) => (
                <tr key={a.slug}>
                  <td><b>{a.owner_name}</b><div className="muted small">{a.username}</div></td>
                  <td className="num">{a.account_number}</td>
                  <td className="right num">{fmtKES(a.balance)}</td>
                  <td><StatusBadge status={a.status} /></td>
                  <td className="right" style={{ whiteSpace: "nowrap" }}>
                    <button className="btn btn-ghost btn-sm" onClick={() => setDialog({ type: "deposit", account: a })}>Deposit</button>
                    <button className="btn btn-ghost btn-sm" onClick={() => setDialog({ type: "withdraw", account: a })}>Withdraw</button>
                    <button className="btn btn-ghost btn-sm" onClick={() => setDialog({ type: "statement", account: a })}>Statement</button>
                    <button className="btn btn-ghost btn-sm" onClick={() => toggle(a)}>{a.status === "ACTIVE" ? "Freeze" : "Unfreeze"}</button>
                    <button className="btn btn-ghost btn-sm" onClick={() => remove(a)}>Delete</button>
                  </td>
                </tr>))}</tbody>
            </table></div>}
        {data && <Pager page={f.page} count={data.count} onPage={(page) => setF({ ...f, page })} />}
      </section>
      {dialog?.type === "statement" && <Statement account={dialog.account} onClose={() => setDialog(null)} />}
      {(dialog?.type === "deposit" || dialog?.type === "withdraw") && <MoneyModal account={dialog.account} kind={dialog.type} onClose={() => setDialog(null)} onDone={done} />}
    </div>
  );
}
