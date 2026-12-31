// src/components/AdminSidebar.jsx
import { useMemo } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import BrandLogo from '../../components/BrandLogo';

const getMenuFromPath = (path) => {
  if (path.startsWith('/admin/members')) return 'members';
  if (path.startsWith('/admin/interactions')) return 'interactions';
  if (path.startsWith('/admin/safety-queue')) return 'safety';
  if (path.startsWith('/admin/discovery')) return 'discovery';
  if (path.startsWith('/admin/conversations')) return 'conversations';
  if (path.startsWith('/admin/app-health')) return 'health';
  if (path.startsWith('/admin/communications')) return 'communications';
  if (path.startsWith('/admin/settings')) return 'settings';
  if (path.startsWith('/admin/users')) return 'members';
  if (path.startsWith('/admin/reports')) return 'reports';
  if (path.startsWith('/admin/flagged-messages')) return 'flags';
  if (path.startsWith('/admin/messages')) return 'support';
  if (path.startsWith('/admin/notifications/email')) return 'email';
  if (path.startsWith('/admin/waitlist')) return 'waitlist';
  return 'overview';
};

const PRIMARY_ITEMS = [
  { key: 'overview', label: 'Overview', icon: 'fas fa-gauge-high', path: '/admin/dashboard' },
  { key: 'members', label: 'Users & management', icon: 'fas fa-users', path: '/admin/members' },
  { key: 'interactions', label: 'Interactions', icon: 'fas fa-network-wired', path: '/admin/interactions' },
  { key: 'conversations', label: 'Messages', icon: 'fas fa-comments', path: '/admin/conversations' },
  { key: 'safety', label: 'Safety queue', icon: 'fas fa-shield-halved', path: '/admin/safety-queue' },
  { key: 'discovery', label: 'Discovery', icon: 'fas fa-layer-group', path: '/admin/discovery' },
  { key: 'health', label: 'App health', icon: 'fas fa-heart-pulse', path: '/admin/app-health' },
  { key: 'communications', label: 'Communications', icon: 'fas fa-bullhorn', path: '/admin/communications' },
  { key: 'settings', label: 'Admin settings', icon: 'fas fa-sliders', path: '/admin/settings' },
];

const SECONDARY_ITEMS = [
  { key: 'support', label: 'Support inbox', icon: 'fas fa-headset', path: '/admin/messages' },
  { key: 'email', label: 'Email notifications', icon: 'fas fa-envelope', path: '/admin/notifications/email' },
  { key: 'reports', label: 'Report workspace', icon: 'fas fa-flag', path: '/admin/reports' },
  { key: 'flags', label: 'Flagged messages', icon: 'fas fa-triangle-exclamation', path: '/admin/flagged-messages' },
  { key: 'waitlist', label: 'Waitlist', icon: 'fas fa-clipboard-list', path: '/admin/waitlist' },
];

export default function AdminSidebar({ collapsed, setCollapsed, activeMenu, onMenuClick }) {
  const navigate = useNavigate();
  const location = useLocation();
  const internalActiveMenu = useMemo(
    () => activeMenu || getMenuFromPath(location.pathname),
    [activeMenu, location.pathname]
  );

  const handleLogout = () => {
    localStorage.removeItem('admin_access');
    localStorage.removeItem('admin_refresh');
    localStorage.removeItem('admin_email');
    localStorage.removeItem('admin_role');
    localStorage.removeItem('admin_capabilities');
    navigate('/admin/login');
  };

  const handleMenuClick = (key, path) => {
    if (location.pathname === path) return;
    if (onMenuClick) onMenuClick(key, path);
    else navigate(path);
  };

  const renderItem = (item) => (
    <li className="nav-item" key={item.key}>
      <button
        className={`nav-link ${internalActiveMenu === item.key ? 'active' : ''}`}
        onClick={() => handleMenuClick(item.key, item.path)}
      >
        <i className={item.icon}></i>
        {!collapsed && <span>{item.label}</span>}
      </button>
    </li>
  );

  return (
    <>
      <button
        type="button"
        className={`admin-mobile-sidebar-toggle ${collapsed ? 'is-open' : ''}`}
        onClick={() => setCollapsed(!collapsed)}
        aria-label={collapsed ? 'Close navigation menu' : 'Open navigation menu'}
      >
        <i className={`fas ${collapsed ? 'fa-xmark' : 'fa-bars'}`}></i>
      </button>
      <button
        type="button"
        className={`admin-sidebar-backdrop ${collapsed ? 'is-visible' : ''}`}
        onClick={() => setCollapsed(false)}
        aria-label="Close navigation menu overlay"
      />
      <aside className={`admin-sidebar ${collapsed ? 'sidebar-collapsed' : ''}`}>
        <div className="sidebar-header">
          {!collapsed ? (
            <div className="d-flex align-items-center justify-content-center gap-2">
              <BrandLogo height={28} />
              <span className="text-white fw-bold">Admin</span>
            </div>
          ) : (
            <BrandLogo variant="mark" height={30} />
          )}
          <button
            type="button"
            className="sidebar-mobile-close"
            onClick={() => setCollapsed(false)}
            aria-label="Close sidebar"
          >
            <i className="fas fa-xmark"></i>
          </button>
        </div>
        <nav className="sidebar-nav">
          <ul className="nav flex-column">
            {PRIMARY_ITEMS.map(renderItem)}
            {!collapsed && <li className="sidebar-section-label">Secondary tools</li>}
            {SECONDARY_ITEMS.map(renderItem)}
            <li className="nav-item mt-auto">
              <button className="nav-link logout-btn" onClick={handleLogout}>
                <i className="fas fa-sign-out-alt"></i>
                {!collapsed && <span>Logout</span>}
              </button>
            </li>
          </ul>
        </nav>
        <div className="sidebar-footer">
          <button className="collapse-btn" onClick={() => setCollapsed(!collapsed)}>
            <i className={`fas ${collapsed ? 'fa-angle-double-right' : 'fa-angle-double-left'}`}></i>
            {!collapsed && <span>Collapse</span>}
          </button>
        </div>
      </aside>
    </>
  );
}
