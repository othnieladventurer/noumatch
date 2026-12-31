import { useState } from 'react';
import { Link } from 'react-router-dom';
import AdminShell from '../components/AdminShell';
import './AdminDashboard.css';

export default function AdminComingSoon({ title, kicker, description, legacyLinks = [] }) {
  const [collapsed, setCollapsed] = useState(false);
  const [darkMode, setDarkMode] = useState(() => localStorage.getItem('admin_theme') === 'dark');

  return (
    <AdminShell pageTitle={title} collapsed={collapsed} setCollapsed={setCollapsed} darkMode={darkMode} setDarkMode={setDarkMode}>
      <div className="mobile-admin-header">
        <div>
          <span className="dashboard-panel-kicker">{kicker}</span>
          <h2>{title}</h2>
          <p className="text-muted mb-0">{description}</p>
        </div>
      </div>
      <section className="dashboard-data-panel">
        <div className="admin-empty-state">
          This area is part of the next build phase. The data gap is shown here instead of estimated numbers.
        </div>
        {legacyLinks.length > 0 && (
          <div className="mt-3">
            <h3 className="h6">Existing tools remain available</h3>
            <div className="d-flex gap-2 flex-wrap">
              {legacyLinks.map((link) => (
                <Link key={link.to} to={link.to} className="btn btn-sm btn-outline-primary">{link.label}</Link>
              ))}
            </div>
          </div>
        )}
      </section>
    </AdminShell>
  );
}
