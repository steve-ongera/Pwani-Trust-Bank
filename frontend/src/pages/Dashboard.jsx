import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { bank, unconfirmed } from "../services/api";
import { Alert, Empty, fmtKES, Icon, Loading, PageHeader, TxRow, useFetch } from "../components/ui";

/** Shown when a send/withdraw lost its connection and we never learned the result. */
function UnconfirmedBanner() {
  const [item, setItem] = useState(unconfirmed.get());
  const [msg, setMsg] = useState(null);
  if (!item) return null;
  const check = async () => {
    try {
      const r = await bank.txByKey(item.key);
      if (r.status === "PENDING") return setMsg("Still processing. Check again in a moment.");
      unconfirmed.clear(); setItem(null);
    } catch (e) {
      if (e.status === 404) { unconfirmed.clear(); setItem(null); } else setMsg(e.detail);
    }
  };
  return (
    <Alert kind="warn">
      <b>A transaction could not be confirmed.</b> It was started while your connection dropped. Do not send it again.
      <div className="row" style={{ marginTop: 8 }}><button className="btn btn-sm" onClick={check}>Check now</button>{msg && <span className="small">{msg}</span>}</div>
    </Alert>
  );
}

export default function Dashboard() {
  const { user } = useAuth();
  const { data, error, loading, reload } = useFetch(() => bank.dashboard(), []);
  const [copied, setCopied] = useState(false);

  useEffect(() => {  // a new notification means money moved: refresh the balance
    window.addEventListener("bank:refresh", reload);
    return () => window.removeEventListener("bank:refresh", reload);
  }, [reload]);

  if (loading && !data) return <Loading />;
  if (error) return <Alert kind="error">{error.detail}</Alert>;
  const usedPct = Math.min(100, (Number(data.daily_used) / Number(data.daily_limit)) * 100);
  const copy = async () => { await navigator.clipboard?.writeText(data.account_number); setCopied(true); setTimeout(() => setCopied(false), 1500); };

  return (
    <div className="stack">
      <PageHeader title="Dashboard" sub={user.full_name} />
      <UnconfirmedBanner />
      {data.status === "FROZEN" && <Alert kind="error">Your account is frozen. You cannot send or receive money. Contact support.</Alert>}

      <section className="passbook" aria-label="Account balance">
        <span className="label">Available balance</span>
        <span className="balance">{fmtKES(data.balance)}</span>
        <span className="acct">Account {data.account_number}
          <button onClick={copy} aria-label="Copy account number">{copied ? "Copied" : <Icon name="copy" />}</button>
        </span>
        <div className="facts">
          <div><span className="label">Received this month</span><b>{fmtKES(data.money_in_this_month)}</b></div>
          <div><span className="label">Spent this month</span><b>{fmtKES(data.money_out_this_month)}</b></div>
          <div>
            <span className="label">Left to send today</span><b>{fmtKES(data.daily_remaining)}</b>
            <div className="progress" aria-hidden="true"><span style={{ width: `${usedPct}%` }} /></div>
          </div>
        </div>
      </section>

      <div className="quick">
        <Link className="btn" to="/send"><Icon name="send" /> Send money</Link>
        <Link className="btn btn-outline" to="/deposit"><Icon name="box-arrow-in-down" /> Deposit</Link>
        <Link className="btn btn-outline" to="/withdraw"><Icon name="box-arrow-up" /> Withdraw</Link>
      </div>

      <section className="panel">
        <div className="panel-head"><h2>Recent activity</h2><Link to="/transactions">View all</Link></div>
        {data.recent.length === 0
          ? <Empty icon="journal-text" title="No transactions yet">Make a deposit to get started.</Empty>
          : <ul className="ledger">{data.recent.map((t) => <TxRow key={t.slug} tx={t} to={`/transactions/${t.slug}`} />)}</ul>}
      </section>
    </div>
  );
}
