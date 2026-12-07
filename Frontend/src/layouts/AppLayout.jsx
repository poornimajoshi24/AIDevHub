import React, { useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import clsx from 'clsx';
import { LayoutGrid, FileText, Github, MessageSquare, Bot, User, LogOut, Menu, X } from 'lucide-react';
import { Logo } from '../components/Logo';
import { useAuth } from '../hooks/useAuth';
import { getAIStatus } from '../services/healthAPI';
import { Alert } from '../components/ui';

const NAV = [
  { to: '/dashboard', label: 'Overview', icon: LayoutGrid },
  { to: '/resume', label: 'Resume review', icon: FileText },
  { to: '/github', label: 'Repository audit', icon: Github },
  { to: '/chat', label: 'Assistant', icon: MessageSquare },
  { to: '/agent', label: 'Agent', icon: Bot },
  { to: '/profile', label: 'Profile', icon: User },
];

export function AppLayout() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [open, setOpen] = useState(false);
  const [ai, setAI] = useState(null);

  useEffect(() => {
    getAIStatus().then(setAI);
  }, []);
  useEffect(() => setOpen(false), [location.pathname]);

  const handleLogout = async () => {
    await logout();
    navigate('/');
  };

  const nav = (
    <nav className="flex flex-col gap-0.5" aria-label="Main">
      {NAV.map(({ to, label, icon: Icon }) => (
        <NavLink
          key={to}
          to={to}
          className={({ isActive }) =>
            clsx(
              'flex items-center gap-2.5 rounded px-3 py-2 text-sm',
              isActive ? 'bg-paper font-medium text-ink shadow-[inset_2px_0_0_#1E6B47]' : 'text-muted hover:bg-paper hover:text-ink'
            )
          }
        >
          <Icon className="h-4 w-4" aria-hidden />
          {label}
        </NavLink>
      ))}
    </nav>
  );

  return (
    <div className="min-h-screen lg:grid lg:grid-cols-[232px_1fr]">
      {/* Sidebar (desktop) */}
      <aside className="hidden border-r border-line bg-surface lg:flex lg:flex-col lg:justify-between lg:p-4">
        <div className="flex flex-col gap-6">
          <div className="px-3 pt-1">
            <Logo to="/dashboard" />
          </div>
          {nav}
        </div>
        <div className="border-t border-line px-3 pt-4 text-sm">
          <p className="truncate font-medium">{user?.name}</p>
          <p className="truncate text-xs text-muted">{user?.email}</p>
          <button onClick={handleLogout} className="mt-3 inline-flex items-center gap-1.5 text-xs text-muted hover:text-ink">
            <LogOut className="h-3.5 w-3.5" aria-hidden /> Log out
          </button>
        </div>
      </aside>

      {/* Top bar (mobile) */}
      <div className="flex h-14 items-center justify-between border-b border-line px-4 lg:hidden">
        <Logo to="/dashboard" />
        <button onClick={() => setOpen((v) => !v)} aria-label={open ? 'Close menu' : 'Open menu'} className="rounded p-2 hover:bg-surface">
          {open ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
        </button>
      </div>
      {open && (
        <div className="border-b border-line bg-surface p-3 lg:hidden">
          {nav}
          <button onClick={handleLogout} className="mt-2 px-3 py-2 text-sm text-muted">
            Log out
          </button>
        </div>
      )}

      <main className="min-w-0 px-5 py-8 sm:px-8 lg:px-12">
        <div className="mx-auto max-w-4xl">
          {ai && !ai.configured && (
            <div className="mb-6">
              <Alert tone="warn">
                AI features are turned off on this server. Set <code>LLM_API_KEY</code> in <code>Backend/.env</code> and restart. Repository
                checks still work without it.
              </Alert>
            </div>
          )}
          <Outlet />
        </div>
      </main>
    </div>
  );
}
