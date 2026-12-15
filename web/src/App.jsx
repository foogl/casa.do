import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { AuthProvider, useAuth } from './lib/auth.jsx';
import { FullScreenSpinner } from './components/ui.jsx';
import { DialogHost } from './components/Dialog.jsx';
import Layout from './components/Layout.jsx';
import Setup from './pages/Setup.jsx';
import Login from './pages/Login.jsx';
import Invite from './pages/Invite.jsx';
import Home from './pages/Home.jsx';
import Systems from './pages/Systems.jsx';
import Members from './pages/Members.jsx';
import Settings from './pages/Settings.jsx';
import ComingSoon from './pages/ComingSoon.jsx';
import Tasks from './pages/Tasks.jsx';
import Shopping from './pages/Shopping.jsx';
import Calendar from './pages/Calendar.jsx';
import Appointments from './pages/Appointments.jsx';
import Recipes from './pages/Recipes.jsx';
import MealPlan from './pages/MealPlan.jsx';
import Budget from './pages/Budget.jsx';
import AssistantPage from './pages/AssistantPage.jsx';

function Guard({ children, admin = false }) {
  const { loading, user, needsSetup } = useAuth();
  const loc = useLocation();
  if (loading) return <FullScreenSpinner />;
  if (needsSetup) return <Navigate to="/setup" replace />;
  if (!user) return <Navigate to={`/login?rd=${encodeURIComponent(loc.pathname + loc.search + loc.hash)}`} replace />;
  if (admin && user.role !== 'admin') return <Navigate to="/" replace />;
  return children;
}

function AppRoutes() {
  return (
    <Routes>
      <Route path="/setup" element={<Setup />} />
      <Route path="/login" element={<Login />} />
      <Route path="/invite/:token" element={<Invite />} />
      <Route element={<Guard><Layout /></Guard>}>
        <Route index element={<Home />} />
        <Route path="systeme" element={<Systems />} />
        <Route path="mitglieder" element={<Guard admin><Members /></Guard>} />
        <Route path="einstellungen" element={<Settings />} />
        <Route path="aufgaben" element={<Tasks />} />
        <Route path="einkauf" element={<Shopping />} />
        <Route path="kalender" element={<Calendar />} />
        <Route path="termine" element={<Appointments />} />
        <Route path="rezepte" element={<Recipes />} />
        <Route path="rezepte/:id" element={<Recipes />} />
        <Route path="essensplan" element={<MealPlan />} />
        <Route path="budget" element={<Budget />} />
        <Route path="assistent" element={<AssistantPage />} />
        <Route path=":module" element={<ComingSoon />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <div className="min-h-screen">
        <AppRoutes />
      </div>
      <DialogHost />
    </AuthProvider>
  );
}
