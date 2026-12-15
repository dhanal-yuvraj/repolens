import { useState } from 'react';
import { describeError } from '../api/client.js';

/** Shared login/register form with client-side checks; the server validates again. */
export default function AuthForm({ mode, onSubmit }) {
  const isRegister = mode === 'register';
  const [values, setValues] = useState({ email: '', username: '', password: '' });
  const [fieldErrors, setFieldErrors] = useState({});
  const [error, setError] = useState(null);
  const [submitting, setSubmitting] = useState(false);

  const update = (field) => (e) => setValues((v) => ({ ...v, [field]: e.target.value }));

  function validate() {
    const errs = {};
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.email.trim())) errs.email = 'Enter a valid email address.';
    if (isRegister) {
      if (!/^[A-Za-z0-9_-]{3,30}$/.test(values.username.trim())) errs.username = '3–30 characters: letters, numbers, - or _.';
      if (values.password.length < 8 || values.password.length > 72) errs.password = 'Use 8–72 characters.';
      else if (!/[A-Za-z]/.test(values.password) || !/\d/.test(values.password)) errs.password = 'Include at least one letter and one number.';
    } else if (!values.password) {
      errs.password = 'Enter your password.';
    }
    return errs;
  }

  async function handleSubmit(event) {
    event.preventDefault();
    const errs = validate();
    setFieldErrors(errs);
    setError(null);
    if (Object.keys(errs).length) return;
    setSubmitting(true);
    try {
      await onSubmit({ email: values.email.trim(), username: values.username.trim(), password: values.password });
    } catch (err) {
      const field = err.details?.field;
      if (field && err.code === 'VALIDATION_ERROR') setFieldErrors({ [field]: err.message });
      else setError(err);
      setSubmitting(false);
    }
  }

  const fieldProps = (name) => ({
    id: name,
    name,
    value: values[name],
    onChange: update(name),
    'aria-invalid': Boolean(fieldErrors[name]),
    'aria-describedby': fieldErrors[name] ? `${name}-error` : undefined,
  });

  return (
    <form className="auth-form" onSubmit={handleSubmit} noValidate>
      {error && (
        <div className="form-alert" role="alert">
          <strong>{describeError(error).title}.</strong> {describeError(error).message}
        </div>
      )}
      <div className="field">
        <label htmlFor="email">Email</label>
        <input type="email" autoComplete="email" maxLength={254} {...fieldProps('email')} />
        {fieldErrors.email && <p id="email-error" className="field-error">{fieldErrors.email}</p>}
      </div>
      {isRegister && (
        <div className="field">
          <label htmlFor="username">Username</label>
          <input type="text" autoComplete="username" maxLength={30} {...fieldProps('username')} />
          {fieldErrors.username && <p id="username-error" className="field-error">{fieldErrors.username}</p>}
        </div>
      )}
      <div className="field">
        <label htmlFor="password">Password</label>
        <input type="password" autoComplete={isRegister ? 'new-password' : 'current-password'} maxLength={72} {...fieldProps('password')} />
        {isRegister && !fieldErrors.password && <p className="field-hint">At least 8 characters, with a letter and a number.</p>}
        {fieldErrors.password && <p id="password-error" className="field-error">{fieldErrors.password}</p>}
      </div>
      <button type="submit" className="btn btn-primary btn-block" disabled={submitting}>
        {submitting ? 'Please wait…' : isRegister ? 'Create account' : 'Log in'}
      </button>
    </form>
  );
}
