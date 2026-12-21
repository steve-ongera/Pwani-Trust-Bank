import { useEffect, useState } from "react";
import { bank } from "../services/api";
import { Alert, Field, Icon, PageHeader, Spinner, fmtKES } from "../components/ui";
import { FlowStatus, useMoneyFlow } from "../components/MoneyFlow";

export default function Send() {
  const flow = useMoneyFlow("/transactions/transfer/");
  const [form, setForm] = useState({ account: "", amount: "", description: "", pin: "" });
  const [look, setLook] = useState({ state: "idle", name: "", error: "" });

  // As soon as 12 digits are typed, show WHO will receive the money.
  useEffect(() => {
    if (form.account.length !== 12) return setLook({ state: "idle", name: "", error: "" });
    let cancelled = false;
    setLook({ state: "loading", name: "", error: "" });
    bank.lookupAccount(form.account)
      .then((r) => !cancelled && setLook({ state: "found", name: r.account_name, error: "" }))
      .catch((e) => !cancelled && setLook({ state: "error", name: "", error: e.detail }));
    return () => { cancelled = true; };
  }, [form.account]);

  const set = (k, digits) => (e) => setForm({ ...form, [k]: digits ? e.target.value.replace(/\D/g, "").slice(0, digits) : e.target.value });
  const ready = look.state === "found" && Number(form.amount) >= 1 && form.pin.length === 4;
  const submit = (e) => {
    e.preventDefault();
    flow.submit({ receiver_account_number: form.account, amount: Number(form.amount).toFixed(2), description: form.description, pin: form.pin });
  };
  const again = () => { flow.reset(); setForm({ account: "", amount: "", description: "", pin: "" }); };

  if (flow.phase !== "idle") {
    return (
      <div className="stack" style={{ maxWidth: 520 }}>
        <PageHeader title="Send money" />
        <div className="panel"><div className="panel-body"><FlowStatus flow={flow} onAgain={again} againLabel="Send more money" /></div></div>
      </div>
    );
  }

  return (
    <div className="stack" style={{ maxWidth: 520 }}>
      <PageHeader title="Send money" sub="To another Pwani Trust account" />
      <form className="panel" onSubmit={submit}>
        <div className="panel-body stack">
          <Field label="Recipient account number" id="acct" hint="12 digits">
            <input id="acct" className="input num" inputMode="numeric" autoComplete="off" value={form.account} onChange={set("account", 12)} placeholder="108273645019" autoFocus />
          </Field>
          {look.state === "loading" && <span className="muted small"><Spinner /> Looking up account</span>}
          {look.state === "error" && <Alert kind="error">{look.error}</Alert>}
          {look.state === "found" && (
            <div className="confirm-name">
              <span className="tx-icon"><Icon name="person-check" /></span>
              <div><div className="muted small">You are sending to</div><b>{look.name.toUpperCase()}</b></div>
            </div>
          )}
          <Field label="Amount (KES)" id="amt"><input id="amt" className="input num" inputMode="decimal" type="number" min="1" step="0.01" value={form.amount} onChange={set("amount")} /></Field>
          <Field label="Note (optional)" id="note"><input id="note" className="input" maxLength={140} value={form.description} onChange={set("description")} placeholder="Rent for December" /></Field>
          <Field label="Your PIN" id="pin"><input id="pin" className="input num" type="password" inputMode="numeric" autoComplete="off" value={form.pin} onChange={set("pin", 4)} /></Field>
          <Alert kind="info">Check the name above carefully. If you send to the wrong account you must request a reversal, and it is not guaranteed.</Alert>
          <button className="btn btn-block" disabled={!ready}>
            <Icon name="send" /> {ready ? `Send ${fmtKES(form.amount)} to ${look.name.split(" ")[0]}` : "Send money"}
          </button>
        </div>
      </form>
    </div>
  );
}
