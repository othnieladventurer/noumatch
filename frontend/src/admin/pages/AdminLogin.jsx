// src/pages/AdminLogin.jsx
import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import axios from 'axios';
import BrandLogo from '../../components/BrandLogo';
import { getAdminApiBase, persistAdminAccessToken } from '../../admin/utils/adminApi';
import { getStoredAdminTheme, hydrateAdminThemeForUser, persistAdminThemePreference } from '../../admin/utils/adminTheme';
import './AdminLogin.css';

const API_BASE = getAdminApiBase();

export default function AdminLogin() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [darkMode, setDarkMode] = useState(() => getStoredAdminTheme() === 'dark');
  const navigate = useNavigate();

  useEffect(() => {
    if (darkMode) {
      document.body.classList.add('dark-mode');
    } else {
      document.body.classList.remove('dark-mode');
    }
  }, [darkMode]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setLoading(true);
    setError('');
    try {
      localStorage.removeItem('access');
      localStorage.removeItem('refresh');
      sessionStorage.removeItem('nm_user_session');

      const url = `${API_BASE}/admin_login/`;
      const res = await axios.post(url, { email, password }, { withCredentials: true });
      persistAdminAccessToken(res.data?.access);
      if (res.data?.refresh) {
        localStorage.setItem('admin_refresh', res.data.refresh);
      }
      localStorage.setItem('admin_email', res.data.staff_email);
      if (res.data?.role) localStorage.setItem('admin_role', res.data.role);
      if (res.data?.capabilities) localStorage.setItem('admin_capabilities', JSON.stringify(res.data.capabilities));
      const nextTheme = hydrateAdminThemeForUser(res.data.staff_email);
      document.body.classList.toggle('dark-mode', nextTheme === 'dark');
      navigate('/admin/dashboard');
    } catch (err) {
      console.error('Admin login error:', err.response?.status, err.response?.data);
      if (!err.response) {
        setError('Impossible de joindre l’API admin. Vérifiez que le backend Django est en cours d’exécution puis réessayez.');
      } else {
        setError(err.response?.data?.error || err.response?.data?.message || 'Login failed. Check credentials.');
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="admin-login">
      <button
        className="login-theme-toggle"
        onClick={() => {
          const nextDarkMode = !darkMode;
          persistAdminThemePreference(nextDarkMode, email || localStorage.getItem('admin_email'));
          setDarkMode(nextDarkMode);
        }}
        aria-label="Toggle dark mode"
      >
        <i className={`fas ${darkMode ? 'fa-sun' : 'fa-moon'}`}></i>
      </button>

      <div className="login-left">
        <div className="brand-content">
          <div className="brand-icon">
            <BrandLogo height={84} />
          </div>
          <h1 className="brand-title">
            <span className="text-danger">NouMatch</span>
            <span> Admin</span>
          </h1>
          <p className="brand-subtitle">Monitor your platform with ease</p>
          <div className="brand-features">
            <div className="feature">
              <i className="fas fa-chart-line"></i>
              <span>Real-time metrics</span>
            </div>
            <div className="feature">
              <i className="fas fa-users"></i>
              <span>User management</span>
            </div>
            <div className="feature">
              <i className="fas fa-shield-alt"></i>
              <span>Safety & security</span>
            </div>
          </div>
        </div>
      </div>

      <div className="login-right">
        <div className="login-card">
          <div className="login-header">
            <h2>Welcome back</h2>
            <p>Sign in to access the admin dashboard</p>
          </div>

          <form onSubmit={handleSubmit}>
            <div className="form-group">
              <label className="form-label">
                <i className="fas fa-envelope"></i>
                Email address
              </label>
              <input
                type="email"
                className="form-input"
                placeholder="admin@noumatch.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                autoFocus
              />
            </div>

            <div className="form-group">
              <label className="form-label">
                <i className="fas fa-lock"></i>
                Password
              </label>
              <input
                type="password"
                className="form-input"
                placeholder="Enter your password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
            </div>

            {error && (
              <div className="error-message">
                <i className="fas fa-exclamation-circle"></i>
                {error}
              </div>
            )}

            <button type="submit" className="login-btn" disabled={loading}>
              {loading ? (
                <>
                  <i className="fas fa-spinner fa-spin"></i>
                  Logging in...
                </>
              ) : (
                <>
                  <i className="fas fa-sign-in-alt"></i>
                  Login
                </>
              )}
            </button>
          </form>

          <div className="login-footer">
            <p>Secure access only for authorized staff</p>
          </div>
        </div>
      </div>
    </div>
  );
}
