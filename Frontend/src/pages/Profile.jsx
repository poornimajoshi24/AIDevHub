import React, { useState } from 'react';
import { useAuth } from '../hooks/useAuth';
import { authAPI } from '../services/authAPI';
import { Alert, Button, Field, Input, PageHeader } from '../components/ui';

export default function Profile() {
  const { user, setUser } = useAuth();
  const [name, setName] = useState(user?.name || '');
  const [githubUsername, setGithubUsername] = useState(user?.githubUsername || '');
  const [state, setState] = useState({ busy: false, error: '', saved: false });

  const submit = async (e) => {
    e.preventDefault();
    setState({ busy: true, error: '', saved: false });
    try {
      const updated = await authAPI.updateProfile({ name, githubUsername });
      setUser(updated);
      setState({ busy: false, error: '', saved: true });
    } catch (err) {
      setState({ busy: false, error: err.message, saved: false });
    }
  };

  return (
    <>
      <PageHeader title="Profile" description={user?.joinedDate ? `Member since ${user.joinedDate}` : undefined} />
      <form onSubmit={submit} className="flex max-w-md flex-col gap-5">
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
          {state.saved && <span className="text-sm text-accent">Changes saved.</span>}
        </div>
      </form>
    </>
  );
}
