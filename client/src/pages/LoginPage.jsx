import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import AuthForm from '../components/AuthForm.jsx';
import { useDocumentTitle } from '../hooks/useDocumentTitle.js';
import { safeRedirect } from '../utils/redirect.js';

export default function LoginPage() {
  const { user, login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  useDocumentTitle('Log in');
  const target = safeRedirect(location.state?.from);
  if (user) return <Navigate to={target} replace />;

  return (
    <div className="container auth-page">
      <div className="auth-card">
        <h1>Log in</h1>
        <p className="muted">Save repositories and keep your analysis history.</p>
        <AuthForm
          mode="login"
          onSubmit={async ({ email, password }) => {
            await login(email, password);
            navigate(target, { replace: true });
          }}
        />
        <p className="auth-switch">No account? <Link to="/register">Create one</Link></p>
      </div>
    </div>
  );
}
