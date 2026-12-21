//src/components/Layout.jsx
import { useEffect, useState } from "react";
import { NavLink, Outlet, useLocation } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import NotificationBell from "./NotificationBell";
import { Icon } from "./ui";
import logo from "../assets/Equity_Bank_Logo.png";

// [path, icon, label, end]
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

// Bottom bar on phones: [path, icon, short label, end]
const CUSTOMER_TABS = [
  ["/dashboard", "house", "Home"],
  ["/deposit", "plus-square", "Deposit"],
  ["/send", "send", "Send"],
  ["/transactions", "journal-text", "Activity"],
];
const ADMIN_TABS = [
  ["/admin", "speedometer2", "Overview", true],
  ["/admin/users", "people", "Users"],
  ["/admin/accounts", "bank", "Accounts"],
  ["/admin/transactions", "journal-text", "Activity"],
];

const STORE_KEY = "pwani:sidebar-collapsed";
const readCollapsed = () => {
  try { return localStorage.getItem(STORE_KEY) === "1"; } catch { return false; }
};

function Sidebar({ open, collapsed, onToggle, onNavigate }) {
  const { user, logout } = useAuth();
  const links = user.role === "ADMIN" ? ADMIN_NAV : CUSTOMER_NAV;
  return (
    <aside className={`sidebar ${open ? "open" : ""}`} aria-label="Main menu">
      <div className="side-head">
        <div className="brand"><img className="side-logo" src={logo} alt="Equity Bank" /><span className="label">Pwani Trust</span></div>
        <button className="side-toggle" onClick={onToggle} aria-label="Open or close sidebar"><Icon name="list" /></button>
      </div>
      {user.role === "ADMIN" && <div className="nav-sep">Administration</div>}
      {links.map(([to, icon, label, end]) => (
        <NavLink key={to} to={to} end={end} title={label} className={({ isActive }) => `nav-item ${isActive ? "active" : ""}`} onClick={onNavigate}>
          <Icon name={icon} /><span className="label">{label}</span>
        </NavLink>
      ))}
      <div className="spacer" />
      <button className="nav-item nav-button" title="Log out" onClick={logout}>
        <Icon name="box-arrow-left" /><span className="label">Log out</span>
      </button>
    </aside>
  );
}

function BottomNav({ onMore }) {
  const { user } = useAuth();
  const tabs = user.role === "ADMIN" ? ADMIN_TABS : CUSTOMER_TABS;
  return (
    <nav className="bottom-nav" aria-label="Quick navigation">
      {tabs.map(([to, icon, label, end]) => (
        <NavLink key={to} to={to} end={end} className={({ isActive }) => `tab ${isActive ? "active" : ""}`}>
          {({ isActive }) => (<><Icon name={isActive && icon === "house" ? "house-fill" : icon} /><span>{label}</span></>)}
        </NavLink>
      ))}
      <button className="tab" onClick={onMore}><Icon name="list" /><span>More</span></button>
    </nav>
  );
}

function Navbar({ onMenu }) {
  const { user, logout } = useAuth();
  const [open, setOpen] = useState(false);
  const { pathname } = useLocation();
  useEffect(() => setOpen(false), [pathname]);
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
  const [menu, setMenu] = useState(false); // phone drawer
  const [collapsed, setCollapsed] = useState(readCollapsed); // desktop rail
  const { pathname } = useLocation();

  useEffect(() => setMenu(false), [pathname]);
  useEffect(() => {
    try { localStorage.setItem(STORE_KEY, collapsed ? "1" : "0"); } catch { /* storage blocked */ }
  }, [collapsed]);
  useEffect(() => {
    if (!menu) return;
    const onKey = (e) => e.key === "Escape" && setMenu(false);
    window.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => { window.removeEventListener("keydown", onKey); document.body.style.overflow = ""; };
  }, [menu]);

  const toggle = () => {
    if (window.matchMedia("(max-width: 860px)").matches) setMenu(false);
    else setCollapsed((c) => !c);
  };

  return (
    <div className={`app ${collapsed ? "collapsed" : ""}`}>
      <Sidebar open={menu} collapsed={collapsed} onToggle={toggle} onNavigate={() => setMenu(false)} />
      {menu && <div className="scrim" onClick={() => setMenu(false)} />}
      <div className="main">
        <Navbar onMenu={() => setMenu(true)} />
        <main className="content"><Outlet /></main>
      </div>
      <BottomNav onMore={() => setMenu(true)} />
    </div>
  );
}