import { useEffect } from 'react';
import AdminSidebar from './AdminSidebar';
import AdminTopNav from './AdminTopNav';

export default function AdminShell({ pageTitle, collapsed, setCollapsed, darkMode, setDarkMode, children }) {
  useEffect(() => {
    document.body.classList.toggle('dark-mode', Boolean(darkMode));
  }, [darkMode]);

  return (
    <div className={`admin-dashboard ${collapsed ? 'sidebar-collapsed' : ''}`}>
      <AdminSidebar collapsed={collapsed} setCollapsed={setCollapsed} />
      <main className="admin-main">
        <AdminTopNav darkMode={darkMode} setDarkMode={setDarkMode} pageTitle={pageTitle} />
        <div className="admin-page-shell mobile-admin-shell">{children}</div>
      </main>
    </div>
  );
}
