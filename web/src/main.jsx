import { StrictMode, Suspense, lazy, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './theme.css';
import './app.css';
import './redesign.css';
import './shell.css';
import { initialHash, linkToken } from './supabase.js';
import { UIProvider } from './ui.jsx';
import Teacher from './Teacher.jsx';
import WeeklyForm from './WeeklyForm.jsx';
import ReportForm from './ReportForm.jsx';
import RegisterForm from './RegisterForm.jsx';

// teachers open their link on a phone; the admin pages load only for the admins
const AdminApp = lazy(() => import('./admin/AdminApp.jsx'));

function readRoute() {
  const h = window.location.hash;
  const m = h.match(/^#t=([A-Za-z0-9_-]{32,128})$/);
  if (m) return { kind: 'teacher', token: m[1] };
  const w = h.match(/^#w=([A-Za-z0-9_-]{32,128})$/);
  if (w) return { kind: 'weekly', token: w[1] };
  const k = h.match(/^#k=([A-Za-z0-9_-]{32,128})$/);
  if (k) return { kind: 'report', token: k[1] };
  const r = h.match(/^#r=([A-Za-z0-9_-]{32,128})$/);
  if (r) return { kind: 'register', token: r[1] };
  return { kind: 'admin', explicit: h.startsWith('#admin') };
}

function Root() {
  const [route, setRoute] = useState(readRoute);
  useEffect(() => {
    const on = () => setRoute(readRoute());
    addEventListener('hashchange', on);
    return () => removeEventListener('hashchange', on);
  }, []);
  // An invite or password-reset link from Supabase: let the admin choose a password.
  const authLink = linkToken ? linkToken.type
    : /type=(invite|recovery)/.test(initialHash) ? initialHash.match(/type=(invite|recovery)/)[1] : null;
  return (
    <UIProvider>
      {route.kind === 'teacher' ? <Teacher token={route.token} />
        : route.kind === 'weekly' ? <WeeklyForm token={route.token} />
        : route.kind === 'report' ? <ReportForm key={route.token} token={route.token} />
        : route.kind === 'register' ? <RegisterForm key={route.token} token={route.token} />
        : <Suspense fallback={null}><AdminApp showLogin={route.explicit || !!authLink} authLink={authLink} /></Suspense>}
    </UIProvider>
  );
}

createRoot(document.getElementById('root')).render(<StrictMode><Root /></StrictMode>);
