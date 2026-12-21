import { useState } from "react";
import { bank } from "../services/api";
import { Alert, Empty, Loading, PageHeader, Pager, TxRow, useFetch } from "../components/ui";

export default function Transactions() {
  const [f, setF] = useState({ type: "", status: "", search: "", page: 1 });
  const [q, setQ] = useState("");
  const { data, error, loading } = useFetch(() => bank.transactions(f), [f]);
  const change = (k) => (e) => setF({ ...f, [k]: e.target.value, page: 1 });

  return (
    <div className="stack">
      <PageHeader title="Transactions" sub="Your full statement" />
      <section className="panel">
        <form className="filters" onSubmit={(e) => { e.preventDefault(); setF({ ...f, search: q, page: 1 }); }}>
          <select className="select" aria-label="Type" value={f.type} onChange={change("type")}>
            <option value="">All types</option><option value="TRANSFER">Transfers</option><option value="DEPOSIT">Deposits</option>
            <option value="WITHDRAWAL">Withdrawals</option><option value="REVERSAL">Reversals</option>
          </select>
          <select className="select" aria-label="Status" value={f.status} onChange={change("status")}>
            <option value="">Any status</option><option value="COMPLETED">Completed</option><option value="PENDING">Pending</option>
            <option value="FAILED">Failed</option><option value="REVERSED">Reversed</option>
          </select>
          <input className="input" placeholder="Search by receipt code" value={q} onChange={(e) => setQ(e.target.value)} />
          <button className="btn btn-outline">Search</button>
        </form>
        {loading && !data ? <Loading /> : error ? <div className="panel-body"><Alert kind="error">{error.detail}</Alert></div>
          : data.results.length === 0 ? <Empty icon="journal-text" title="No transactions found">Try clearing the filters.</Empty>
          : <ul className="ledger">{data.results.map((t) => <TxRow key={t.slug} tx={t} to={`/transactions/${t.slug}`} />)}</ul>}
        {data && <Pager page={f.page} count={data.count} onPage={(page) => setF({ ...f, page })} />}
      </section>
    </div>
  );
}
