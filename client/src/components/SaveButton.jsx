import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, describeError } from '../api/client.js';
import { useAuth } from '../context/AuthContext.jsx';

export default function SaveButton({ owner, repo }) {
  const { user } = useAuth();
  const [savedId, setSavedId] = useState(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  useEffect(() => {
    if (!user) return undefined;
    let cancelled = false;
    api.checkSaved(owner, repo)
      .then((res) => !cancelled && setSavedId(res.data.id))
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [user, owner, repo]);

  if (!user) {
    return <Link to="/login" className="btn btn-secondary btn-sm" title="Log in to save repositories">☆ Save</Link>;
  }

  async function toggle() {
    setBusy(true);
    setMessage('');
    try {
      if (savedId) {
        await api.removeSaved(savedId);
        setSavedId(null);
      } else {
        const res = await api.saveRepo(owner, repo);
        setSavedId(res.data.id);
      }
    } catch (err) {
      setMessage(describeError(err).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <button type="button" className={`btn btn-sm ${savedId ? 'btn-primary' : 'btn-secondary'}`} onClick={toggle} disabled={busy} aria-pressed={Boolean(savedId)}>
        {savedId ? '★ Saved' : '☆ Save'}
      </button>
      {message && <span className="inline-error" role="alert">{message}</span>}
    </>
  );
}
