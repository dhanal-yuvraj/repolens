import { Link, Navigate, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import AuthForm from '../components/AuthForm.jsx';
import { useDocumentTitle } from '../hooks/useDocumentTitle.js';

export default function RegisterPage() {
  const { user, register } = useAuth();
  const navigate = useNavigate();
  useDocumentTitle('Create account');
  if (user) return <Navigate to="/dashboard" replace />;

  return (
    <div className="container auth-page">
      <div className="auth-card">
        <h1>Create an account</h1>
        <p className="muted">Optional — analysis works without an account.</p>
        <AuthForm
          mode="register"
          onSubmit={async (data) => {
            await register(data);
            navigate('/dashboard', { replace: true });
          }}
        />
        <p className="auth-switch">Already registered? <Link to="/login">Log in</Link></p>
      </div>
    </div>
  );
}
