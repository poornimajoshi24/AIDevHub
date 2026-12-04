import React from 'react';
import { Link, Outlet } from 'react-router-dom';
import { Logo } from '../components/Logo';
import { useAuth } from '../hooks/useAuth';

export function PublicLayout() {
  const { user } = useAuth();
  return (
    <div className="flex min-h-screen flex-col">
      <header className="border-b border-line">
        <div className="mx-auto flex h-14 max-w-5xl items-center justify-between px-5">
          <Logo />
          <nav className="flex items-center gap-1 text-sm">
            {user ? (
              <Link to="/dashboard" className="rounded px-3 py-1.5 font-medium text-accent hover:bg-accent-soft">
                Open dashboard
              </Link>
            ) : (
              <>
                <Link to="/login" className="rounded px-3 py-1.5 text-muted hover:text-ink">
                  Log in
                </Link>
                <Link to="/signup" className="rounded bg-accent px-3 py-1.5 font-medium text-white hover:bg-accent-hover">
                  Sign up
                </Link>
              </>
            )}
          </nav>
        </div>
      </header>
      <main className="flex-1">
        <Outlet />
      </main>
      <footer className="border-t border-line py-6 text-center text-xs text-muted">
        Built by Poornima Joshi.{' '}
        <a className="underline underline-offset-2 hover:text-ink" href="https://github.com/poornimajoshi24/AIDevHub">
          Source code on GitHub
        </a>
        .{' '}
        <a className="underline underline-offset-2 hover:text-ink" href="/api-docs">
          API documentation
        </a>
        .
      </footer>
    </div>
  );
}
