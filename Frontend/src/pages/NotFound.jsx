import React from 'react';
import { Link } from 'react-router-dom';

export default function NotFound() {
  return (
    <div className="mx-auto max-w-md px-5 py-24 text-center">
      <p className="text-4xl font-semibold text-muted">404</p>
      <h1 className="mt-3 text-xl font-semibold">This page does not exist</h1>
      <p className="mt-2 text-muted">The link may be wrong, or the page was moved.</p>
      <Link to="/" className="mt-6 inline-block rounded bg-accent px-4 py-2 text-sm font-medium text-white hover:bg-accent-hover">
        Go to the home page
      </Link>
    </div>
  );
}
