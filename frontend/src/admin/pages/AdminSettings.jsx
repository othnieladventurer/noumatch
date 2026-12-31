import { useCallback, useEffect, useState } from 'react';
import AdminShell from '../components/AdminShell';
import AdminPageSpinner from '../components/AdminPageSpinner';
import { adminRequest, getAdminApiBase } from '../utils/adminApi';
import { formatDateTime } from '../utils/mobileAdmin';
import './AdminDashboard.css';

const API_BASE = getAdminApiBase();
const ROLE_OPTIONS = ['analyst', 'support', 'moderator'];

export default function AdminSettings() {
  const [collapsed, setCollapsed] = useState(false);
  const [darkMode, setDarkMode] = useState(() => localStorage.getItem('admin_theme') === 'dark');
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busyUserId, setBusyUserId] = useState(null);
  const [notice, setNotice] = useState('');

  const fetchSettings = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await adminRequest({ method: 'get', url: `${API_BASE}/settings/` });
      setData(res.data);
    } catch (err) {
      setError(err.response?.data?.error || err.message || 'Could not load admin settings.');
      setData(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchSettings();
  }, [fetchSettings]);

  const changeRole = async (staffId, role) => {
    setBusyUserId(staffId);
    setNotice('');
    setError('');
    try {
      await adminRequest({
        method: 'post',
        url: `${API_BASE}/settings/`,
        data: { user_id: staffId, role, reason: 'Role change from admin settings' },
      });
      setNotice('Staff role updated and audited.');
      await fetchSettings();
    } catch (err) {
      setError(err.response?.data?.error || 'Could not change the role.');
    } finally {
      setBusyUserId(null);
    }
  };

  const isSuperuser = data?.viewer_role === 'superuser';

  return (
    <AdminShell pageTitle="Admin settings" collapsed={collapsed} setCollapsed={setCollapsed} darkMode={darkMode} setDarkMode={setDarkMode}>
      <div className="mobile-admin-header">
        <div>
          <span className="dashboard-panel-kicker">Admin settings</span>
          <h2>Server-owned configuration, roles, and audit history</h2>
          <p className="text-muted mb-0">Only a superuser can manage staff roles. Changes are written to the audit log.</p>
        </div>
      </div>

      {error && <div className="alert alert-danger">{error}</div>}
      {notice && <div className="alert alert-success py-2">{notice}</div>}
      {loading && !data ? (
        <AdminPageSpinner label="Loading settings" />
      ) : data ? (
        <>
          <section className="mobile-mini-grid">
            <div><span>Initial discovery batch</span><strong>{data.config.discovery_initial_limit}</strong></div>
            <div><span>Daily discovery cap</span><strong>{data.config.discovery_daily_limit}</strong></div>
            <div><span>Unlock size</span><strong>{data.config.discovery_unlock_size}</strong></div>
            <div><span>Coup de coeur base</span><strong>{data.config.coup_de_coeur_base_limit}</strong></div>
            <div><span>Coup de coeur max</span><strong>{data.config.coup_de_coeur_max_limit}</strong></div>
            <div><span>Event retention</span><strong>{data.config.mobile_event_retention_days} days</strong></div>
          </section>
          <p className="admin-note mt-2">{data.config.note}</p>

          <section className="dashboard-data-panel mt-3">
            <div className="dashboard-panel-header">
              <div>
                <span className="dashboard-panel-kicker">Staff access</span>
                <h3>Roles</h3>
                <p>analyst: aggregate read-only · support: tickets · moderator: cases and restrictions · superuser: configuration and staff</p>
              </div>
            </div>
            <div className="table-responsive">
              <table className="table admin-table mb-0 align-middle">
                <thead>
                  <tr><th>Staff</th><th>Email</th><th>Role</th><th></th></tr>
                </thead>
                <tbody>
                  {data.staff.map((staff) => (
                    <tr key={staff.id}>
                      <td><strong>{staff.name}</strong></td>
                      <td>{staff.email}</td>
                      <td><span className="badge bg-secondary">{staff.role}</span></td>
                      <td>
                        {isSuperuser && !staff.is_superuser && (
                          <select
                            className="form-select form-select-sm"
                            value={ROLE_OPTIONS.includes(staff.role) ? staff.role : 'moderator'}
                            disabled={busyUserId === staff.id}
                            onChange={(e) => changeRole(staff.id, e.target.value)}
                            aria-label={`Role for ${staff.email}`}
                          >
                            {ROLE_OPTIONS.map((role) => <option key={role} value={role}>{role}</option>)}
                          </select>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="dashboard-data-panel mt-3">
            <div className="dashboard-panel-header">
              <div>
                <span className="dashboard-panel-kicker">Audit history</span>
                <h3>Recent admin changes</h3>
              </div>
            </div>
            {data.recent_audit.length === 0 ? (
              <div className="admin-empty-state">No admin changes recorded yet.</div>
            ) : (
              <div className="table-responsive">
                <table className="table admin-table mb-0 align-middle">
                  <thead><tr><th>When</th><th>Actor</th><th>Action</th><th>Target</th><th>Reason</th></tr></thead>
                  <tbody>
                    {data.recent_audit.map((row) => (
                      <tr key={row.id}>
                        <td>{formatDateTime(row.created_at)}</td>
                        <td>{row.actor}</td>
                        <td>{row.action}</td>
                        <td>{row.target_type} #{row.target_id}</td>
                        <td>{row.reason || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      ) : null}
    </AdminShell>
  );
}
