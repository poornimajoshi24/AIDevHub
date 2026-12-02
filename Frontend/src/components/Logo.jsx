import React from 'react';
import { Link } from 'react-router-dom';

export function Logo({ to = '/' }) {
  return (
    <Link to={to} className="inline-flex items-center gap-2 font-semibold text-ink">
      <svg viewBox="0 0 32 32" className="h-6 w-6" aria-hidden>
        <rect width="32" height="32" rx="7" fill="#1E6B47" />
        <path d="M9 16.5l4.5 4.5L23 11.5" fill="none" stroke="#fff" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      AIDevHub
    </Link>
  );
}
