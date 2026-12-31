// src/components/AdminTopNav.jsx
import { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { persistAdminThemePreference } from '../utils/adminTheme';
import './AdminTopNav.css';

const getEnvironmentLabel = () => {
  const host = window.location.hostname;
  if (host.includes('staging')) return 'Staging';
  const env = import.meta.env.VITE_APP_ENVIRONMENT || import.meta.env.MODE;
  if (env === 'production') return 'Production';
  if (env === 'staging') return 'Staging';
  if (host === 'localhost' || host === '127.0.0.1') return 'Development';
  return env ? String(env) : 'Development';
};

export default function AdminTopNav({ darkMode, setDarkMode }) {
  const navigate = useNavigate();
  const adminEmail = localStorage.getItem('admin_email') || 'Admin';
  const adminRole = localStorage.getItem('admin_role') || 'staff';
  const adminName = adminEmail.includes('@') ? adminEmail.split('@')[0] : adminEmail;
  const initials = (adminName.trim().slice(0, 2) || 'AD').toUpperCase();
  const [environment] = useState(getEnvironmentLabel);
  const [searchTerm, setSearchTerm] = useState('');
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const dropdownRef = useRef(null);
  const avatarRef = useRef(null);

  const handleLogout = () => {
    localStorage.removeItem('admin_access');
    localStorage.removeItem('admin_refresh');
    localStorage.removeItem('admin_email');
    navigate('/admin/login');
  };

  const handleThemeToggle = () => {
    const nextDarkMode = !darkMode;
    persistAdminThemePreference(nextDarkMode, adminEmail);
    setDarkMode(nextDarkMode);
  };

  const handleRefreshPage = () => {
    window.dispatchEvent(new CustomEvent('admin:refresh-page'));
  };

  const handleSearchSubmit = (event) => {
    event.preventDefault();
    const q = searchTerm.trim();
    navigate(q ? `/admin/members?q=${encodeURIComponent(q)}` : '/admin/members');
  };

  // Close dropdown when clicking outside
  useEffect(() => {
    const handleClickOutside = (event) => {
      if (
        dropdownOpen &&
        dropdownRef.current &&
        !dropdownRef.current.contains(event.target) &&
        avatarRef.current &&
        !avatarRef.current.contains(event.target)
      ) {
        setDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [dropdownOpen]);

  return (
    <nav className="admin-navbar admin-saas-topbar">
      <form className="ast-search" onSubmit={handleSearchSubmit} role="search">
        <i className="fas fa-magnifying-glass" aria-hidden="true"></i>
        <input
          type="search"
          value={searchTerm}
          onChange={(event) => setSearchTerm(event.target.value)}
          placeholder="Search members..."
          aria-label="Search members"
        />
      </form>

      <div className="ast-actions">
        <span
          className={`ast-env ast-env-${environment.toLowerCase()}`}
          title={`Environment: ${environment}`}
        >
          <span className="ast-env-dot" aria-hidden="true"></span>
          {environment}
        </span>

        <div className="ast-divider" aria-hidden="true"></div>

        <button
          type="button"
          className="ast-icon-btn"
          onClick={handleRefreshPage}
          aria-label="Refresh current admin page"
          title="Refresh current page"
        >
          <i className="fas fa-rotate-right"></i>
        </button>
        <button
          type="button"
          className="ast-icon-btn"
          onClick={handleThemeToggle}
          aria-label="Toggle dark mode"
          title={darkMode ? 'Switch to light mode' : 'Switch to dark mode'}
        >
          <i className={`fas ${darkMode ? 'fa-sun' : 'fa-moon'}`}></i>
        </button>

        <div
          className="ast-account"
          ref={avatarRef}
          onClick={() => setDropdownOpen((prev) => !prev)}
          role="button"
          tabIndex={0}
          aria-haspopup="menu"
          aria-expanded={dropdownOpen}
          onKeyDown={(event) => {
            if (event.key === 'Enter' || event.key === ' ') {
              event.preventDefault();
              setDropdownOpen((prev) => !prev);
            }
          }}
        >
          <span className="ast-avatar" aria-hidden="true">{initials}</span>
          <span className="ast-account-copy">
            <span className="ast-account-name">{adminName}</span>
            <span className="ast-account-role">{adminRole}</span>
          </span>
          <i className={`fas fa-chevron-down ast-chevron ${dropdownOpen ? 'open' : ''}`}></i>

          {dropdownOpen && (
            <div
              className="ast-menu"
              role="menu"
              ref={dropdownRef}
              onClick={(event) => event.stopPropagation()}
            >
              <div className="ast-menu-head">
                <strong>{adminName}</strong>
                <span>{adminEmail} · {adminRole}</span>
              </div>
              <button type="button" className="ast-menu-item ast-menu-danger" role="menuitem" onClick={handleLogout}>
                <i className="fas fa-arrow-right-from-bracket"></i>
                Sign out
              </button>
            </div>
          )}
        </div>
      </div>
    </nav>
  );
}
