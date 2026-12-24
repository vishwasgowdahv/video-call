import { Loader2 } from 'lucide-react';
import ActiveCallOverlay from './components/ActiveCallOverlay.jsx';
import IncomingCallOverlay from './components/IncomingCallOverlay.jsx';
import Logo from './components/Logo.jsx';
import { AuthProvider, useAuth } from './context/AuthContext.jsx';
import { CallProvider } from './context/CallContext.jsx';
import { ThemeProvider } from './context/ThemeContext.jsx';
import { ToastProvider } from './context/ToastContext.jsx';
import AuthPage from './pages/AuthPage.jsx';
import DashboardPage from './pages/DashboardPage.jsx';

function SplashScreen() {
  return (
    <div className="splash-screen">
      <Logo />
      <Loader2 size={22} className="spin" aria-hidden="true" />
      <span className="sr-only">Loading Cove</span>
    </div>
  );
}

function Root() {
  const { user, loading } = useAuth();
  if (loading) return <SplashScreen />;
  return user ? <DashboardPage /> : <AuthPage />;
}

export default function App() {
  return (
    <ThemeProvider>
      <ToastProvider>
        <AuthProvider>
          <CallProvider>
            <Root />
            <IncomingCallOverlay />
            <ActiveCallOverlay />
          </CallProvider>
        </AuthProvider>
      </ToastProvider>
    </ThemeProvider>
  );
}
