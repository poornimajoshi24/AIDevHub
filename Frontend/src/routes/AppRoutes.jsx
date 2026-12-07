import React from 'react';
import { Routes, Route } from 'react-router-dom';
import { PublicLayout } from '../layouts/PublicLayout';
import { AppLayout } from '../layouts/AppLayout';
import ProtectedRoute from './ProtectedRoute';
import Landing from '../pages/Landing';
import { Login, Signup, VerifyEmail, ForgotPassword } from '../pages/Auth';
import Dashboard from '../pages/Dashboard';
import ResumeReview from '../pages/ResumeReview';
import RepoAudit from '../pages/RepoAudit';
import Assistant from '../pages/Assistant';
import Agent from '../pages/Agent';
import Profile from '../pages/Profile';
import NotFound from '../pages/NotFound';

export function AppRoutes() {
  return (
    <Routes>
      <Route element={<PublicLayout />}>
        <Route path="/" element={<Landing />} />
        <Route path="/login" element={<Login />} />
        <Route path="/signup" element={<Signup />} />
        <Route path="/verify-email" element={<VerifyEmail />} />
        <Route path="/forgot-password" element={<ForgotPassword />} />
      </Route>

      <Route
        element={
          <ProtectedRoute>
            <AppLayout />
          </ProtectedRoute>
        }
      >
        <Route path="/dashboard" element={<Dashboard />} />
        <Route path="/resume" element={<ResumeReview />} />
        <Route path="/resume/:id" element={<ResumeReview />} />
        <Route path="/github" element={<RepoAudit />} />
        <Route path="/github/:id" element={<RepoAudit />} />
        <Route path="/chat" element={<Assistant />} />
        <Route path="/agent" element={<Agent />} />
        <Route path="/agent/:id" element={<Agent />} />
        <Route path="/profile" element={<Profile />} />
      </Route>

      <Route element={<PublicLayout />}>
        <Route path="*" element={<NotFound />} />
      </Route>
    </Routes>
  );
}
