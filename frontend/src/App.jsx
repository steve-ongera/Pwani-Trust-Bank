import { Navigate, Outlet, Route, Routes, useLocation } from "react-router-dom";
import { useAuth } from "./context/AuthContext";
import Layout from "./components/Layout";
import { Loading } from "./components/ui";

import Login from "./pages/Login";
import Register from "./pages/Register";
import Dashboard from "./pages/Dashboard";
import Send from "./pages/Send";
import Deposit from "./pages/Deposit";
import Withdraw from "./pages/Withdraw";
import Transactions from "./pages/Transactions";
import TransactionDetail from "./pages/TransactionDetail";
import Reversals from "./pages/Reversals";
import Notifications from "./pages/Notifications";

import AdminDashboard from "./pages/admin/AdminDashboard";
import AdminUsers from "./pages/admin/AdminUsers";
import AdminAccounts from "./pages/admin/AdminAccounts";
import AdminTransactions from "./pages/admin/AdminTransactions";
import AdminReversals from "./pages/admin/AdminReversals";
import AdminNotifications from "./pages/admin/AdminNotifications";

const home = (user) => (user?.role === "ADMIN" ? "/admin" : "/dashboard");

/** Only lets the right role through. Wrong role goes to its own home, no logged-in user goes to /login. */
function Guard({ role }) {
  const { user, ready } = useAuth();
  const location = useLocation();
  if (!ready) return <Loading />;
  if (!user) return <Navigate to="/login" replace state={{ from: location }} />;
  if (role && user.role !== role) return <Navigate to={home(user)} replace />;
  return <Outlet />;
}

/** Login and register are for logged-out visitors only. */
function GuestOnly() {
  const { user, ready } = useAuth();
  if (!ready) return <Loading />;
  return user ? <Navigate to={home(user)} replace /> : <Outlet />;
}

function Root() {
  const { user, ready } = useAuth();
  if (!ready) return <Loading />;
  return <Navigate to={user ? home(user) : "/login"} replace />;
}

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<Root />} />

      <Route element={<GuestOnly />}>
        <Route path="/login" element={<Login />} />
        <Route path="/register" element={<Register />} />
      </Route>

      {/* Both roles: notifications are shared */}
      <Route element={<Guard />}>
        <Route element={<Layout />}>
          <Route path="/notifications" element={<Notifications />} />
        </Route>
      </Route>

      {/* Customer area. Detail pages use the slug from the API, never a numeric id. */}
      <Route element={<Guard role="CUSTOMER" />}>
        <Route element={<Layout />}>
          <Route path="/dashboard" element={<Dashboard />} />
          <Route path="/send" element={<Send />} />
          <Route path="/deposit" element={<Deposit />} />
          <Route path="/withdraw" element={<Withdraw />} />
          <Route path="/transactions" element={<Transactions />} />
          <Route path="/transactions/:slug" element={<TransactionDetail />} />
          <Route path="/reversals" element={<Reversals />} />
        </Route>
      </Route>

      {/* Admin area */}
      <Route element={<Guard role="ADMIN" />}>
        <Route element={<Layout />}>
          <Route path="/admin" element={<AdminDashboard />} />
          <Route path="/admin/users" element={<AdminUsers />} />
          <Route path="/admin/accounts" element={<AdminAccounts />} />
          <Route path="/admin/transactions" element={<AdminTransactions />} />
          <Route path="/admin/reversals" element={<AdminReversals />} />
          <Route path="/admin/notifications" element={<AdminNotifications />} />
        </Route>
      </Route>

      <Route path="*" element={<Root />} />
    </Routes>
  );
}
