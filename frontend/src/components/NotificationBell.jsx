//src/components/NotificationBell.jsx
import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { bank } from "../services/api";
import { fmtDate, Icon } from "./ui";

const POLL_MS = 5000;

/**
 * Near-real-time notifications by polling. Every 5s we ask only for items newer than
 * the last one we saw (?since=...). New money events also fire "bank:refresh" so the
 * dashboard balance updates by itself. Swap for WebSockets (Django Channels) later.
 */
export default function NotificationBell() {
  const [items, setItems] = useState([]);
  const [unread, setUnread] = useState(0);
  const [open, setOpen] = useState(false);
  const [toasts, setToasts] = useState([]);
  const latest = useRef(null);
  const box = useRef(null);

  const poll = useCallback(async () => {
    try {
      const since = latest.current;
      const { results } = await bank.notifications(since ? { since } : {});
      if (results.length) {
        latest.current = results[0].created_at;
        if (since) {
          setItems((prev) => [...results, ...prev].slice(0, 30));
          setToasts((t) => [...results.slice(0, 3), ...t]);
          results.slice(0, 3).forEach((n) => setTimeout(() => setToasts((t) => t.filter((x) => x.slug !== n.slug)), 7000));
          if (results.some((n) => n.kind === "CREDIT" || n.kind === "DEBIT")) window.dispatchEvent(new Event("bank:refresh"));
        } else setItems(results);
      }
      setUnread((await bank.unreadCount()).unread);
    } catch { /* offline or token refreshing: try again on the next tick */ }
  }, []);

  useEffect(() => {
    poll();
    const id = setInterval(() => { if (!document.hidden) poll(); }, POLL_MS);
    return () => clearInterval(id);
  }, [poll]);

  useEffect(() => {
    const close = (e) => box.current && !box.current.contains(e.target) && setOpen(false);
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);

  const markAll = async () => {
    await bank.markAllRead();
    setItems((p) => p.map((n) => ({ ...n, is_read: true })));
    setUnread(0);
  };
  const markOne = async (n) => {
    if (n.is_read) return;
    setItems((p) => p.map((x) => (x.slug === n.slug ? { ...x, is_read: true } : x)));
    setUnread((u) => Math.max(0, u - 1));
    try { await bank.markRead(n.slug); } catch { /* will sync on next poll */ }
  };

  return (
    <div ref={box} style={{ position: "relative" }}>
      <button className="icon-btn" onClick={() => setOpen((o) => !o)} aria-label={`Notifications, ${unread} unread`} aria-expanded={open}>
        <Icon name="bell" />{unread > 0 && <span className="dot">{unread > 9 ? "9+" : unread}</span>}
      </button>
      {open && (
        <div className="dropdown">
          <div className="dd-head"><b>Notifications</b><button className="btn btn-ghost btn-sm" onClick={markAll} disabled={!unread}>Mark all read</button></div>
          <div className="dd-body">
            {items.length === 0 && <div className="empty">You are all caught up.</div>}
            {items.slice(0, 8).map((n) => (
              <button key={n.slug} className={`dd-item ${n.is_read ? "" : "unread"}`} onClick={() => markOne(n)}>
                <span className="tx-icon"><Icon name={n.kind === "CREDIT" ? "arrow-down-left" : n.kind === "DEBIT" ? "arrow-up-right" : "info-circle"} /></span>
                <span><b>{n.title}</b><br /><span className="small">{n.message}</span><br /><span className="muted small">{fmtDate(n.created_at)}</span></span>
              </button>
            ))}
          </div>
          <div className="dd-head" style={{ borderTop: "1px solid var(--line)", borderBottom: 0 }}>
            <Link to="/notifications" onClick={() => setOpen(false)}>See all notifications</Link>
          </div>
        </div>
      )}
      <div className="toasts" aria-live="polite">
        {toasts.map((n) => (
          <div key={n.slug} className="toast"><Icon name="bell" /><div><b>{n.title}</b><span className="small">{n.message}</span></div></div>
        ))}
      </div>
    </div>
  );
}
