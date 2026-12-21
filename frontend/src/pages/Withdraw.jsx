import { useState } from "react";
import { Field, Icon, PageHeader } from "../components/ui";
import { FlowStatus, useMoneyFlow } from "../components/MoneyFlow";

export default function Withdraw() {
  const flow = useMoneyFlow("/transactions/withdraw/");
  const [f, setF] = useState({ amount: "", pin: "" });
  const submit = (e) => { e.preventDefault(); flow.submit({ amount: Number(f.amount).toFixed(2), pin: f.pin, description: "Withdrawal" }); };
  const again = () => { flow.reset(); setF({ amount: "", pin: "" }); };
  return (
    <div className="stack" style={{ maxWidth: 520 }}>
      <PageHeader title="Withdraw" sub="Take money out of your account" />
      <div className="panel"><div className="panel-body stack">
        {flow.phase !== "idle" ? <FlowStatus flow={flow} onAgain={again} /> : (
          <form className="stack" onSubmit={submit}>
            <Field label="Amount (KES)" id="amt"><input id="amt" className="input num" type="number" min="1" step="0.01" autoFocus value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} /></Field>
            <Field label="Your PIN" id="pin"><input id="pin" className="input num" type="password" inputMode="numeric" value={f.pin} onChange={(e) => setF({ ...f, pin: e.target.value.replace(/\D/g, "").slice(0, 4) })} /></Field>
            <button className="btn btn-block" disabled={!(Number(f.amount) >= 1 && f.pin.length === 4)}><Icon name="box-arrow-up" /> Withdraw</button>
          </form>
        )}
      </div></div>
    </div>
  );
}
