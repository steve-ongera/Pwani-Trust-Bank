import { Link } from "react-router-dom";
import { bank } from "../services/api";
import { Alert, Empty, fmtDate, fmtKES, Loading, PageHeader, StatusBadge, useFetch } from "../components/ui";

export default function Reversals() {
  const { data, error, loading } = useFetch(() => bank.reversals(), []);
  return (
    <div className="stack">
      <PageHeader title="Reversal requests" sub="Transfers you asked the bank to take back" />
      <section className="panel">
        {loading ? <Loading /> : error ? <div className="panel-body"><Alert kind="error">{error.detail}</Alert></div>
          : data.results.length === 0 ? <Empty icon="arrow-counterclockwise" title="No reversal requests">Open a completed transfer to request one.</Empty>
          : <div className="table-wrap"><table>
              <thead><tr><th>Receipt</th><th>Amount</th><th>Reason</th><th>Status</th><th>Requested</th></tr></thead>
              <tbody>{data.results.map((r) => (
                <tr key={r.slug}>
                  <td><Link to={`/transactions/${r.transaction.slug}`}>{r.transaction.reference}</Link></td>
                  <td className="num">{fmtKES(r.transaction.amount)}</td>
                  <td>{r.reason}{r.review_note && <div className="muted small">Bank: {r.review_note}</div>}</td>
                  <td><StatusBadge status={r.status} /></td>
                  <td className="muted small">{fmtDate(r.created_at)}</td>
                </tr>))}</tbody>
            </table></div>}
      </section>
    </div>
  );
}
