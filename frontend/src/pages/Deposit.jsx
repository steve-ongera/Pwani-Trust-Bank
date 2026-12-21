import { useState } from "react";
import { Alert, Field, Icon, PageHeader } from "../components/ui";
import { FlowStatus, useMoneyFlow } from "../components/MoneyFlow";

export default function Deposit() {
  const flow = useMoneyFlow("/transactions/deposit/");
  const [amount, setAmount] = useState("");
  const submit = (e) => { e.preventDefault(); flow.submit({ amount: Number(amount).toFixed(2), description: "Deposit" }); };
  return (
    <div className="stack" style={{ maxWidth: 520 }}>
      <PageHeader title="Deposit" sub="Add money to your account" />
      <div className="panel"><div className="panel-body stack">
        {flow.phase !== "idle" ? <FlowStatus flow={flow} onAgain={() => { flow.reset(); setAmount(""); }} /> : (
          <form className="stack" onSubmit={submit}>
            <Alert kind="info">In this learning app deposits are simulated. A real bank credits you after a branch, agent or card payment.</Alert>
            <Field label="Amount (KES)" id="amt"><input id="amt" className="input num" type="number" min="1" step="0.01" autoFocus value={amount} onChange={(e) => setAmount(e.target.value)} /></Field>
            <button className="btn btn-block" disabled={!(Number(amount) >= 1)}><Icon name="box-arrow-in-down" /> Deposit</button>
          </form>
        )}
      </div></div>
    </div>
  );
}
