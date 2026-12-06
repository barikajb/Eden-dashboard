import { Navigate, Route, Routes } from "react-router-dom";
import { AuthProvider, useAuth } from "./auth/AuthContext.jsx";
import AppShell from "./components/AppShell.jsx";
import LoginScreen from "./components/LoginScreen.jsx";
import Logo from "./components/ui/Logo.jsx";
import BookPage from "./pages/BookPage.jsx";
import BookingLinkPage from "./pages/BookingLinkPage.jsx";
import CommissionsPage from "./pages/CommissionsPage.jsx";
import LeadFinderPage from "./pages/LeadFinderPage.jsx";
import PipelinePage from "./pages/PipelinePage.jsx";
import TeamPage from "./pages/TeamPage.jsx";

function RequireAuth({ children }) {
  const { user, status } = useAuth();
  if (status === "checking") {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-4 text-sm text-slate-400">
        <Logo size={44} withText={false} />
        Signing you in…
      </div>
    );
  }
  return user ? children : <LoginScreen />;
}

function AdminOnly({ children }) {
  const { isAdmin } = useAuth();
  return isAdmin ? children : <Navigate to="/" replace />;
}

export default function App() {
  return (
    <Routes>
      {/* public: prospects book a walkthrough, no login */}
      <Route path="/book" element={<BookPage />} />

      <Route
        element={
          <AuthProvider>
            <RequireAuth>
              <AppShell />
            </RequireAuth>
          </AuthProvider>
        }
      >
        <Route index element={<LeadFinderPage />} />
        <Route path="pipeline" element={<PipelinePage />} />
        <Route path="commissions" element={<CommissionsPage />} />
        <Route path="booking-link" element={<BookingLinkPage />} />
        <Route path="team" element={<AdminOnly><TeamPage /></AdminOnly>} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}
