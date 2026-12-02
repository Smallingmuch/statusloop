import { Route, Routes } from "react-router-dom";
import InstallPrompt from "./components/InstallPrompt";
import Layout from "./components/Layout";
import { useReminderSync } from "./lib/useReminderSync";
import AddStatus from "./pages/AddStatus";
import Dashboard from "./pages/Dashboard";
import Repost from "./pages/Repost";

export default function App() {
  useReminderSync();
  return (
    <>
      <InstallPrompt />
      <Routes>
        <Route element={<Layout />}>
          <Route path="/" element={<Dashboard />} />
          <Route path="/new" element={<AddStatus />} />
          <Route path="/repost/:id" element={<Repost />} />
          <Route path="*" element={<Dashboard />} />
        </Route>
      </Routes>
    </>
  );
}
