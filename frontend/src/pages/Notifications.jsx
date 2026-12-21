import { useState } from "react";
import { bank } from "../services/api";
import { Alert, Empty, fmtDate, Icon, Loading, PageHeader, Pager, useFetch } from "../components/ui";

export default function Notifications() {
  const [page, setPage] = useState(1);
  const { data, error, loading, reload } = useFetch(() => bank.notifications({ page }), [page]);
  const markAll = async () => { await bank.markAllRead(); reload(); };
  return (
    <div className="stack" style={{ maxWidth: 760 }}>
      <PageHeader title="Notifications"><button className="btn btn-outline btn-sm" onClick={markAll}>Mark all read</button></PageHeader>
      <section className="panel">
        {loading && !data ? <Loading /> : error ? <div className="panel-body"><Alert kind="error">{error.detail}</Alert></div>
          : data.results.length === 0 ? <Empty icon="bell" title="Nothing here yet">Money received, sent and reversed will show up here.</Empty>
          : <ul className="ledger">{data.results.map((n) => (
              <li key={n.slug}><div style={{ background: n.is_read ? "transparent" : "var(--m50)" }}>
                <span className="tx-icon"><Icon name={n.kind === "CREDIT" ? "arrow-down-left" : n.kind === "DEBIT" ? "arrow-up-right" : "info-circle"} /></span>
                <div><b>{n.title}</b><div className="small">{n.message}</div><div className="muted small">{fmtDate(n.created_at)}</div></div>
                <span />
              </div></li>))}</ul>}
        {data && <Pager page={page} count={data.count} onPage={setPage} />}
      </section>
    </div>
  );
}
