import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth';
import { authAPI } from '../services/authAPI';
import { Alert, Button, Field, Input, PageHeader } from '../components/ui';

function Section({ title, description, children }) {
  return (
    <section className="grid gap-6 border-b border-line py-8 md:grid-cols-[220px_1fr]">
      <div>
        <h2 className="font-semibold">{title}</h2>
        {description && <p className="mt-1 text-sm text-muted">{description}</p>}
      </div>
      <div className="max-w-md">{children}</div>
    </section>
  );
}

function Details() {
  const { user, setUser } = useAuth();
  const [name, setName] = useState(user?.name || '');
  const [githubUsername, setGithubUsername] = useState(user?.githubUsername || '');
  const [state, setState] = useState({ busy: false, error: '', done: '' });

  const submit = async (e) => {
    e.preventDefault();
    setState({ busy: true, error: '', done: '' });
    try {
      setUser(await authAPI.updateProfile({ name, githubUsername }));
      setState({ busy: false, error: '', done: 'Changes saved.' });
    } catch (err) {
      setState({ busy: false, error: err.message, done: '' });
    }
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-5">
      <Field label="Name" htmlFor="name">
        <Input id="name" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} required />
      </Field>
      <Field label="Email" htmlFor="email" hint="Email cannot be changed.">
        <Input id="email" value={user?.email || ''} disabled className="bg-surface text-muted" />
      </Field>
      <Field label="GitHub username" htmlFor="gh" hint="Used to prefill repository links.">
        <Input id="gh" value={githubUsername} onChange={(e) => setGithubUsername(e.target.value)} placeholder="octocat" />
      </Field>
      {state.error && <Alert>{state.error}</Alert>}
      <div className="flex items-center gap-3">
        <Button type="submit" loading={state.busy}>
          Save changes
        </Button>
        {state.done && <span className="text-sm text-accent">{state.done}</span>}
      </div>
    </form>
  );
}

function ChangePassword() {
  const [form, setForm] = useState({ current: '', next: '', confirm: '' });
  const [state, setState] = useState({ busy: false, error: '', done: '' });

  const submit = async (e) => {
    e.preventDefault();
    if (form.next !== form.confirm) return setState({ busy: false, error: 'The new passwords do not match.', done: '' });
    setState({ busy: true, error: '', done: '' });
    try {
      await authAPI.changePassword(form.current, form.next);
      setForm({ current: '', next: '', confirm: '' });
      setState({ busy: false, error: '', done: 'Password changed. Other devices were signed out.' });
    } catch (err) {
      setState({ busy: false, error: err.message, done: '' });
    }
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-5">
      <Field label="Current password" htmlFor="cur">
        <Input id="cur" type="password" autoComplete="current-password" value={form.current} onChange={(e) => setForm({ ...form, current: e.target.value })} required />
      </Field>
      <Field label="New password" htmlFor="new" hint="At least 8 characters, with a letter and a number.">
        <Input id="new" type="password" autoComplete="new-password" value={form.next} onChange={(e) => setForm({ ...form, next: e.target.value })} required />
      </Field>
      <Field label="Confirm new password" htmlFor="conf">
        <Input id="conf" type="password" autoComplete="new-password" value={form.confirm} onChange={(e) => setForm({ ...form, confirm: e.target.value })} required />
      </Field>
      {state.error && <Alert>{state.error}</Alert>}
      <div className="flex items-center gap-3">
        <Button type="submit" variant="secondary" loading={state.busy}>
          Change password
        </Button>
        {state.done && <span className="text-sm text-accent">{state.done}</span>}
      </div>
    </form>
  );
}

function DeleteAccount() {
  const { setUser } = useAuth();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState('');
  const [state, setState] = useState({ busy: false, error: '' });

  const submit = async (e) => {
    e.preventDefault();
    setState({ busy: true, error: '' });
    try {
      await authAPI.deleteAccount(password);
      setUser(null);
      navigate('/', { replace: true });
    } catch (err) {
      setState({ busy: false, error: err.message });
    }
  };

  if (!open) {
    return (
      <Button variant="danger-outline" onClick={() => setOpen(true)}>
        Delete my account
      </Button>
    );
  }
  return (
    <form onSubmit={submit} className="flex flex-col gap-4 rounded-md border border-fail/30 bg-fail-soft/40 p-4">
      <p className="text-sm">This permanently deletes your account, every resume review and every repository audit. It cannot be undone.</p>
      <Field label="Enter your password to confirm" htmlFor="delpw">
        <Input id="delpw" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
      </Field>
      {state.error && <Alert>{state.error}</Alert>}
      <div className="flex gap-2">
        <Button type="submit" variant="danger-solid" loading={state.busy}>
          Delete permanently
        </Button>
        <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

export default function Profile() {
  const { user } = useAuth();
  return (
    <>
      <PageHeader title="Profile" description={user?.joinedDate ? `Member since ${user.joinedDate}` : undefined} />
      <Section title="Your details">
        <Details />
      </Section>
      <Section title="Password" description="Changing it signs you out on other devices.">
        <ChangePassword />
      </Section>
      <Section title="Delete account" description="Removes your account and all saved analyses.">
        <DeleteAccount />
      </Section>
    </>
  );
}
