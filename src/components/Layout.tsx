import { Link, Outlet } from "react-router-dom";
import NotificationRouter from "./NotificationRouter";

export default function Layout() {
  return (
    <>
      <NotificationRouter />
      <header className="topbar">
        <Link to="/" className="brand">StatusLoop</Link>
      </header>
      <Outlet />
    </>
  );
}
