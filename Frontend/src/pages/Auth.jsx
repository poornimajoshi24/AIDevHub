import React, { useEffect, useState } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { Eye, EyeOff, Check, X } from 'lucide-react';
import clsx from 'clsx';
import { useAuth } from '../hooks/useAuth';
import { authAPI } from '../services/authAPI';
import { Alert, Button, Field, Input, Spinner } from '../components/ui';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function AuthCard({ title, subtitle, children, footer }) {
  return (
    <div className="mx-auto max-w-sm px-5 py-16">
      <h1 className="text-2xl font-semibold">{title}</h1>
      {subtitle && <p className="mt-1 text-muted">{subtitle}</p>}
      <div className="mt-8">{children}</div>
      {footer && <p className="mt-6 text-sm text-muted">{footer}</p>}
    </div>
  );
}

function PasswordInput({ id, value, onChange, autoComplete }) {
  const [visible, setVisible] = useState(false);
  return (
    <div className="relative">
      <Input id={id} type={visible ? 'text' : 'password'} autoComplete={autoComplete} required value={value} onChange={onChange} className="pr-10" />
      <button
        type="button"
        onClick={() => setVisible((v) => !v)}
        className="absolute inset-y-0 right-0 flex w-10 items-center justify-center text-muted hover:text-ink"
        aria-label={visible ? 'Hide password' : 'Show password'}
      >
        {visible ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
      </button>
    </div>
  );
}

const passwordRules = (pw) => [
  { label: 'At least 8 characters', ok: pw.length >= 8 },
  { label: 'A letter and a number', ok: /[a-zA-Z]/.test(pw) && /\d/.test(pw) },
];

function PasswordRules({ password }) {
  return (
    <ul className="flex flex-col gap-1 text-xs">
      {passwordRules(password).map((r) => (
        <li key={r.label} className={clsx('flex items-center gap-1.5', r.ok ? 'text-accent' : 'text-muted')}>
          {r.ok ? <Check className="h-3.5 w-3.5" /> : <X className="h-3.5 w-3.5" />} {r.label}
        </li>
      ))}
    </ul>
  );
}

const passwordOk = (pw) => passwordRules(pw).every((r) => r.ok);

export function Login() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [form, setForm] = useState({ email: location.state?.email || '', password: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    if (!EMAIL_RE.test(form.email.trim())) return setError('Please enter a valid email address.');
    if (!form.password) return setError('Enter your password.');
    setBusy(true);
    try {
      const user = await login(form.email.trim(), form.password);
      navigate(user.isVerified ? location.state?.from || '/dashboard' : '/verify-email', { replace: true });
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthCard
      title="Log in"
      subtitle="Welcome back."
      footer={
        <>
          New here?{' '}
          <Link to="/signup" className="font-medium text-accent hover:underline">
            Create an account
          </Link>
        </>
      }
    >
      <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
        {location.state?.message && <Alert tone="info">{location.state.message}</Alert>}
        {error && <Alert>{error}</Alert>}
        <Field label="Email" htmlFor="email">
          <Input id="email" type="email" autoComplete="email" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
        </Field>
        <Field label="Password" htmlFor="password">
          <PasswordInput id="password" autoComplete="current-password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
        </Field>
        <Link to="/forgot-password" state={{ email: form.email }} className="-mt-1 self-end text-sm text-accent hover:underline">
          Forgot password?
        </Link>
        <Button type="submit" loading={busy}>
          Log in
        </Button>
      </form>
    </AuthCard>
  );
}

export function Signup() {
  const { signup } = useAuth();
  const navigate = useNavigate();
  const [form, setForm] = useState({ name: '', email: '', password: '', confirm: '' });
  const [error, setError] = useState('');
  const [exists, setExists] = useState(false);
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    setExists(false);
    if (!form.name.trim()) return setError('Enter your name.');
    if (!EMAIL_RE.test(form.email.trim())) return setError('Please enter a valid email address.');
    if (!passwordOk(form.password)) return setError('Choose a password that meets the rules below.');
    if (form.password !== form.confirm) return setError('The two passwords do not match.');
    setBusy(true);
    try {
      const user = await signup(form.name.trim(), form.email.trim(), form.password);
      navigate(user.isVerified ? '/dashboard' : '/verify-email', { replace: true });
    } catch (err) {
      if (err.statusCode === 409) setExists(true);
      else setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthCard
      title="Create your account"
      subtitle="Free. Your resume files are never stored."
      footer={
        <>
          Already have an account?{' '}
          <Link to="/login" className="font-medium text-accent hover:underline">
            Log in
          </Link>
        </>
      }
    >
      <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
        {error && <Alert>{error}</Alert>}
        {exists && (
          <Alert tone="warn">
            An account with this email already exists.{' '}
            <Link to="/login" state={{ email: form.email.trim() }} className="font-medium underline">
              Log in
            </Link>{' '}
            or{' '}
            <Link to="/forgot-password" state={{ email: form.email.trim() }} className="font-medium underline">
              reset your password
            </Link>
            .
          </Alert>
        )}
        <Field label="Name" htmlFor="name">
          <Input id="name" autoComplete="name" required maxLength={80} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
        </Field>
        <Field label="Email" htmlFor="email" hint="We will send a code to check that this address is yours.">
          <Input id="email" type="email" autoComplete="email" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
        </Field>
        <Field label="Password" htmlFor="password">
          <PasswordInput id="password" autoComplete="new-password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
        </Field>
        <PasswordRules password={form.password} />
        <Field label="Confirm password" htmlFor="confirm">
          <PasswordInput id="confirm" autoComplete="new-password" value={form.confirm} onChange={(e) => setForm({ ...form, confirm: e.target.value })} />
        </Field>
        <Button type="submit" loading={busy} className="mt-2">
          Create account
        </Button>
      </form>
    </AuthCard>
  );
}

function CodeInput({ value, onChange }) {
  return (
    <Input
      id="code"
      inputMode="numeric"
      autoComplete="one-time-code"
      maxLength={6}
      placeholder="000000"
      value={value}
      onChange={(e) => onChange(e.target.value.replace(/\D/g, '').slice(0, 6))}
      className="h-12 text-center font-mono text-xl tracking-[0.5em]"
    />
  );
}

/** Shown after sign-up (and on login) until the user enters the emailed code. */
export function VerifyEmail() {
  const { user, setUser, loading, logout } = useAuth();
  const navigate = useNavigate();
  const [code, setCode] = useState('');
  const [state, setState] = useState({ busy: false, error: '', info: '' });
  const [cooldown, setCooldown] = useState(60);

  useEffect(() => {
    if (cooldown <= 0) return undefined;
    const t = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  if (loading) return <div className="py-16 text-center"><Spinner label="Loading" /></div>;
  if (!user) return <Navigate to="/login" replace />;
  if (user.isVerified) return <Navigate to="/dashboard" replace />;

  const submit = async (e) => {
    e.preventDefault();
    if (code.length !== 6) return setState({ busy: false, error: 'Enter the 6-digit code from the email.', info: '' });
    setState({ busy: true, error: '', info: '' });
    try {
      setUser(await authAPI.verifyEmail(code));
      navigate('/dashboard', { replace: true });
    } catch (err) {
      setState({ busy: false, error: err.message, info: '' });
    }
  };

  const resend = async () => {
    setState({ busy: false, error: '', info: '' });
    try {
      const message = await authAPI.resendVerification();
      setState({ busy: false, error: '', info: message });
      setCooldown(60);
    } catch (err) {
      setState({ busy: false, error: err.message, info: '' });
    }
  };

  return (
    <AuthCard title="Check your email" subtitle={`We sent a 6-digit code to ${user.email}. It expires in 10 minutes.`}>
      <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
        {state.error && <Alert>{state.error}</Alert>}
        {state.info && <Alert tone="info">{state.info}</Alert>}
        <Field label="Verification code" htmlFor="code">
          <CodeInput value={code} onChange={setCode} />
        </Field>
        <Button type="submit" loading={state.busy}>
          Verify email
        </Button>
      </form>
      <div className="mt-6 flex flex-col gap-2 text-sm text-muted">
        <p>
          Didn&rsquo;t get it? Check spam, or{' '}
          {cooldown > 0 ? (
            <span>resend in {cooldown}s</span>
          ) : (
            <button onClick={resend} className="font-medium text-accent hover:underline">
              send a new code
            </button>
          )}
          .
        </p>
        <p>
          Wrong email?{' '}
          <button
            onClick={async () => {
              await logout();
              navigate('/signup');
            }}
            className="font-medium text-accent hover:underline"
          >
            Sign up again
          </button>
        </p>
      </div>
    </AuthCard>
  );
}

export function ForgotPassword() {
  const { setUser } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [step, setStep] = useState('email'); // email | reset
  const [email, setEmail] = useState(location.state?.email || '');
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [state, setState] = useState({ busy: false, error: '', info: '' });

  const requestCode = async (e) => {
    e.preventDefault();
    if (!EMAIL_RE.test(email.trim())) return setState({ busy: false, error: 'Please enter a valid email address.', info: '' });
    setState({ busy: true, error: '', info: '' });
    try {
      const message = await authAPI.forgotPassword(email.trim());
      setState({ busy: false, error: '', info: message });
      setStep('reset');
    } catch (err) {
      setState({ busy: false, error: err.message, info: '' });
    }
  };

  const reset = async (e) => {
    e.preventDefault();
    if (code.length !== 6) return setState({ ...state, error: 'Enter the 6-digit code from the email.' });
    if (!passwordOk(password)) return setState({ ...state, error: 'Choose a password that meets the rules below.' });
    if (password !== confirm) return setState({ ...state, error: 'The two passwords do not match.' });
    setState({ busy: true, error: '', info: state.info });
    try {
      setUser(await authAPI.resetPassword({ email: email.trim(), code, password }));
      navigate('/dashboard', { replace: true });
    } catch (err) {
      setState({ busy: false, error: err.message, info: '' });
    }
  };

  return (
    <AuthCard
      title="Reset your password"
      subtitle={step === 'email' ? 'Enter your account email and we will send you a code.' : `Enter the code sent to ${email.trim()} and choose a new password.`}
      footer={
        <Link to="/login" className="font-medium text-accent hover:underline">
          Back to log in
        </Link>
      }
    >
      {step === 'email' ? (
        <form onSubmit={requestCode} className="flex flex-col gap-4" noValidate>
          {state.error && <Alert>{state.error}</Alert>}
          <Field label="Email" htmlFor="email">
            <Input id="email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
          </Field>
          <Button type="submit" loading={state.busy}>
            Send code
          </Button>
        </form>
      ) : (
        <form onSubmit={reset} className="flex flex-col gap-4" noValidate>
          {state.info && <Alert tone="info">{state.info}</Alert>}
          {state.error && <Alert>{state.error}</Alert>}
          <Field label="Code" htmlFor="code">
            <CodeInput value={code} onChange={setCode} />
          </Field>
          <Field label="New password" htmlFor="password">
            <PasswordInput id="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
          </Field>
          <PasswordRules password={password} />
          <Field label="Confirm new password" htmlFor="confirm">
            <PasswordInput id="confirm" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
          </Field>
          <Button type="submit" loading={state.busy}>
            Change password
          </Button>
          <button type="button" onClick={() => setStep('email')} className="self-start text-sm text-muted hover:text-ink">
            Use a different email
          </button>
        </form>
      )}
    </AuthCard>
  );
}
