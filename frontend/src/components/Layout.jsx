import { useEffect, useState } from "react";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import NotificationBell from "./NotificationBell";
import { Icon } from "./ui";

const CUSTOMER_NAV = [
  ["/dashboard", "grid-1x2", "Dashboard"],
  ["/send", "send", "Send money"],
  ["/deposit", "box-arrow-in-down", "Deposit"],
  ["/withdraw", "box-arrow-up", "Withdraw"],
  ["/transactions", "journal-text", "Transactions"],
  ["/reversals", "arrow-counterclockwise", "Reversals"],
  ["/notifications", "bell", "Notifications"],
];
const ADMIN_NAV = [
  ["/admin", "speedometer2", "Overview", true],
  ["/admin/users", "people", "Users"],
  ["/admin/accounts", "bank", "Accounts"],
  ["/admin/transactions", "journal-text", "Transactions"],
  ["/admin/reversals", "arrow-counterclockwise", "Reversals"],
  ["/admin/notifications", "megaphone", "Announcements"],
];

function Sidebar({ open, onNavigate }) {
  const { user, logout } = useAuth();
  const links = user.role === "ADMIN" ? ADMIN_NAV : CUSTOMER_NAV;
  return (
    <aside className={`sidebar ${open ? "open" : ""}`}>
      <div className="brand"><Icon name="bank2" /> Pwani Trust</div>
      {user.role === "ADMIN" && <div className="nav-sep">Administration</div>}
      {links.map(([to, icon, label, end]) => (
        <NavLink key={to} to={to} end={end} className={({ isActive }) => `nav-item ${isActive ? "active" : ""}`} onClick={onNavigate}>
          <Icon name={icon} />{label}
        </NavLink>
      ))}
      <div className="spacer" />
      <button className="nav-item" style={{ background: "none", border: 0, font: "inherit", cursor: "pointer" }} onClick={logout}>
        <Icon name="box-arrow-left" />Log out
      </button>
    </aside>
  );
}

function Navbar({ onMenu }) {
  const { user, logout } = useAuth();
  const [open, setOpen] = useState(false);
  const hour = new Date().getHours();
  const greet = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
  const initials = (user.full_name || user.username).split(" ").map((s) => s[0]).join("").slice(0, 2).toUpperCase();
  return (
    <header className="topbar">
      <button className="icon-btn menu-btn" onClick={onMenu} aria-label="Open menu"><Icon name="list" /></button>
      <div className="hello grow">{greet}, {user.first_name || user.username}</div>
      <NotificationBell />
      <div className="userbox">
        <button className="icon-btn" onClick={() => setOpen((o) => !o)} aria-label="Account menu" aria-expanded={open}><span className="avatar">{initials}</span></button>
        {open && (
          <div className="dropdown" style={{ width: 240 }}>
            <div className="dd-head"><div><b>{user.full_name}</b><div className="muted small">{user.role === "ADMIN" ? "Administrator" : `Account ${user.account?.account_number}`}</div></div></div>
            <button className="dd-item" onClick={logout}><Icon name="box-arrow-left" /> Log out</button>
          </div>
        )}
      </div>
    </header>
  );
}

export default function Layout() {
  const [menu, setMenu] = useState(false);
  const { pathname } = useLocation();
  useEffect(() => setMenu(false), [pathname]);
  return (
    <div className="app">
      <Sidebar open={menu} onNavigate={() => setMenu(false)} />
      <div className="main">
        <Navbar onMenu={() => setMenu((m) => !m)} />
        <main className="content"><Outlet /></main>
      </div>
    </div>
  );
}
