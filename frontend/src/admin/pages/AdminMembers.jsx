import { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import AdminShell from '../components/AdminShell';
import AdminPageSpinner from '../components/AdminPageSpinner';
import { adminRequest, getAdminApiBase } from '../utils/adminApi';
import { formatDateTime, formatNumber, formatRelative } from '../utils/mobileAdmin';
import './AdminDashboard.css';
import './AdminMembersList.css';

const API_BASE = getAdminApiBase();

const EMPTY_FORM = {
  first_name: '',
  last_name: '',
  username: '',
  email: '',
  password: '',
  gender: '',
  city: '',
  country: '',
  bio: '',
  birth_date: '',
  account_type: 'free',
  is_verified: false,
  is_active: true,
};

const initialsOf = (member) => {
  const first = (member.first_name || member.full_name || '?').trim()[0] || '?';
  const last = (member.last_name || '').trim()[0] || '';
  return (first + last).toUpperCase();
};

const stateInfo = (member) => {
  if (member.active_sanction) {
    const type = member.active_sanction.action_type;
    const tone = type === 'shadow_ban' ? 'dark' : type === 'restriction' ? 'warn' : 'danger';
    return { label: member.active_sanction.action_type_label || type, tone };
  }
  if (!member.is_active) return { label: 'Inactive', tone: 'danger' };
  return { label: 'Active', tone: 'good' };
};

export default function AdminMembers() {
  const [searchParams] = useSearchParams();
  const [collapsed, setCollapsed] = useState(false);
  const [darkMode, setDarkMode] = useState(() => localStorage.getItem('admin_theme') === 'dark');
  const [q, setQ] = useState(searchParams.get('q') || '');
  const [state, setState] = useState(searchParams.get('state') || 'all');
  const [platform, setPlatform] = useState('');
  const [version, setVersion] = useState('');
  const [lastSeen, setLastSeen] = useState(searchParams.get('last_seen') || '');
  const [environment, setEnvironment] = useState('release');
  const [sort, setSort] = useState('newest');
  const [page, setPage] = useState(1);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [formBusy, setFormBusy] = useState(false);
  const [formError, setFormError] = useState('');
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState('');

  useEffect(() => {
    if (searchParams.get('q')) setQ(searchParams.get('q'));
    if (searchParams.get('state')) setState(searchParams.get('state'));
    if (searchParams.get('last_seen')) setLastSeen(searchParams.get('last_seen'));
  }, [searchParams]);

  const fetchMembers = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await adminRequest({
        method: 'get',
        url: `${API_BASE}/members/`,
        params: {
          q: q.trim(),
          state,
          platform,
          version,
          last_seen: lastSeen,
          environment,
          sort,
          page,
          page_size: 25,
        },
      });
      setData(res.data);
    } catch (err) {
      setError(err.response?.data?.error || err.message || 'Could not load members.');
      setData(null);
    } finally {
      setLoading(false);
    }
  }, [q, state, platform, version, lastSeen, environment, sort, page]);

  useEffect(() => {
    const timer = setTimeout(fetchMembers, 250);
    return () => clearTimeout(timer);
  }, [fetchMembers]);

  useEffect(() => {
    setPage(1);
  }, [q, state, platform, version, lastSeen, environment, sort]);

  useEffect(() => {
    const handleRefresh = () => fetchMembers();
    window.addEventListener('admin:refresh-page', handleRefresh);
    return () => window.removeEventListener('admin:refresh-page', handleRefresh);
  }, [fetchMembers]);

  const resetFilters = () => {
    setQ('');
    setState('all');
    setPlatform('');
    setVersion('');
    setLastSeen('');
    setEnvironment('release');
    setSort('newest');
  };

  const canWrite = Boolean(data?.capabilities?.members_write);

  const openCreate = () => {
    setEditing(null);
    setForm(EMPTY_FORM);
    setFormError('');
    setShowForm(true);
  };

  const openEdit = (member) => {
    setEditing(member);
    setForm({
      first_name: member.first_name || '',
      last_name: member.last_name || '',
      username: member.username || '',
      email: member.email || '',
      password: '',
      gender: member.gender || '',
      city: member.city || '',
      country: member.country || '',
      bio: member.bio || '',
      birth_date: member.birth_date || '',
      account_type: member.account_type || 'free',
      is_verified: Boolean(member.is_verified),
      is_active: Boolean(member.is_active),
    });
    setFormError('');
    setShowForm(true);
  };

  const submitForm = async (event) => {
    event.preventDefault();
    setFormError('');
    setFormBusy(true);
    try {
      if (editing) {
        const payload = { ...form };
        if (!payload.password) delete payload.password;
        payload.birth_date = payload.birth_date || null;
        await adminRequest({ method: 'patch', url: `${API_BASE}/members/${editing.id}/`, data: payload });
      } else {
        await adminRequest({ method: 'post', url: `${API_BASE}/members/`, data: form });
      }
      setShowForm(false);
      setEditing(null);
      await fetchMembers();
    } catch (err) {
      setFormError(err.response?.data?.error || err.message || 'Could not save this user.');
    } finally {
      setFormBusy(false);
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleteBusy(true);
    setDeleteError('');
    try {
      await adminRequest({ method: 'delete', url: `${API_BASE}/members/${deleteTarget.id}/` });
      setDeleteTarget(null);
      if ((data?.data?.length || 0) === 1 && page > 1) {
        setPage(page - 1);
      } else {
        await fetchMembers();
      }
    } catch (err) {
      setDeleteError(err.response?.data?.error || err.message || 'Could not delete this user.');
    } finally {
      setDeleteBusy(false);
    }
  };

  const rows = data?.data || [];

  return (
    <AdminShell pageTitle="Members" collapsed={collapsed} setCollapsed={setCollapsed} darkMode={darkMode} setDarkMode={setDarkMode}>
      <div className="members-saas">
        <div className="ms-toolbar">
          <div className="ms-heading">
            <h1>Members</h1>
            <p>
              {data ? `${formatNumber(data.total)} member${data.total === 1 ? '' : 's'}` : 'Loading...'}
              {' · '}
              {data?.meta?.note || 'Last seen prefers measured mobile events.'}
            </p>
          </div>
          {canWrite && (
            <button type="button" className="ms-primary-btn" onClick={openCreate}>
              <i className="fas fa-plus"></i> New user
            </button>
          )}
        </div>

        <section className="ms-filters">
          <div className="ms-search">
            <i className="fas fa-magnifying-glass"></i>
            <input
              placeholder="Search name, email, username"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              aria-label="Search members"
            />
          </div>
          <select className="ms-select" value={state} onChange={(e) => setState(e.target.value)} aria-label="Account state">
            <option value="all">All states</option>
            <option value="active">Active</option>
            <option value="sanctioned">Any active sanction</option>
            <option value="limited">Limited account</option>
            <option value="shadow_banned">Shadow banned</option>
            <option value="suspended">Temporarily suspended</option>
            <option value="banned">Permanently banned</option>
            <option value="warned">Warned</option>
            <option value="restricted">Restricted (any)</option>
            <option value="reported">Reported</option>
            <option value="verified">Verified</option>
          </select>
          <select className="ms-select" value={lastSeen} onChange={(e) => setLastSeen(e.target.value)} aria-label="Last seen">
            <option value="">Any last seen</option>
            <option value="24h">Last 24 hours</option>
            <option value="7d">Last 7 days</option>
            <option value="30d">Last 30 days</option>
          </select>
          <select className="ms-select" value={platform} onChange={(e) => setPlatform(e.target.value)} aria-label="Platform">
            <option value="">Any platform</option>
            {(data?.facets?.platforms || []).map((item) => <option key={item} value={item}>{item}</option>)}
            <option value="ios">iOS</option>
            <option value="android">Android</option>
          </select>
          <select className="ms-select" value={version} onChange={(e) => setVersion(e.target.value)} aria-label="App version">
            <option value="">Any version</option>
            {(data?.facets?.versions || []).map((item) => <option key={item} value={item}>{item}</option>)}
          </select>
          <select className="ms-select" value={environment} onChange={(e) => setEnvironment(e.target.value)} aria-label="Environment">
            <option value="release">Release builds</option>
            <option value="all">All environments</option>
            <option value="expo_go">Expo Go</option>
            <option value="development">Development</option>
          </select>
          <select className="ms-select" value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Sort">
            <option value="newest">Newest</option>
            <option value="oldest">Oldest</option>
            <option value="last_seen">Last seen</option>
            <option value="reports">Most reported</option>
          </select>
          <button type="button" className="ms-clear-btn" onClick={resetFilters}>Clear</button>
        </section>

        {error && <div className="alert alert-danger py-2 small">{error}</div>}

        <section className="ms-card">
          {loading && !data ? (
            <AdminPageSpinner label="Loading users" />
          ) : rows.length === 0 ? (
            <div className="ms-empty">
              <i className="fas fa-user-slash"></i>
              <span>No members match these filters.</span>
            </div>
          ) : (
            <>
              <div className="ms-table-head">
                <span>Member</span>
                <span>State</span>
                <span>Profile</span>
                <span>Last seen</span>
                <span className="ms-col-app">App</span>
                <span className="ms-col-reports">Reports</span>
                <span className="ms-col-matches">Matches</span>
                <span></span>
              </div>
              <div className="ms-rows">
                {rows.map((member) => {
                  const info = stateInfo(member);
                  const pct = Math.max(0, Math.min(100, Number(member.profile_completion_percent) || 0));
                  return (
                    <div key={member.id} className="ms-row">
                      <div className="ms-user">
                        <span className={`ms-avatar tone-${member.id % 6}`} aria-hidden="true">{initialsOf(member)}</span>
                        <div className="ms-user-copy">
                          <Link to={`/admin/members/${member.id}`} className="ms-name">{member.full_name}</Link>
                          <span className="ms-email">{member.email}</span>
                        </div>
                        {member.is_verified && (
                          <i className="fas fa-circle-check ms-verified" title="Verified"></i>
                        )}
                      </div>
                      <div className="ms-col-state">
                        <span className={`ms-pill ms-pill-${info.tone}`}>{info.label}</span>
                      </div>
                      <div className="ms-col-profile" title={`Profile ${pct}% complete`}>
                        <div className="ms-progress"><span style={{ width: `${pct}%` }} /></div>
                        <span className="ms-muted">{pct}%</span>
                      </div>
                      <div className="ms-col-seen" title={member.last_seen_source}>
                        <span>{formatRelative(member.last_seen_at)}</span>
                        <small>{formatDateTime(member.last_seen_at)}</small>
                      </div>
                      <div className="ms-col-app">
                        {member.platform ? (
                          <>
                            <span>{member.platform} · {member.app_version || '?'}</span>
                            {member.environment && <small>{member.environment}</small>}
                          </>
                        ) : (
                          <span className="ms-muted">—</span>
                        )}
                      </div>
                      <div className="ms-col-reports">
                        {member.reports_received_count > 0 ? (
                          <span className="ms-count-danger">{formatNumber(member.reports_received_count)}</span>
                        ) : (
                          <span className="ms-muted">0</span>
                        )}
                      </div>
                      <div className="ms-col-matches">{formatNumber(member.matches_count)}</div>
                      <div className="ms-actions">
                        <Link to={`/admin/members/${member.id}`} className="ms-act-btn">View</Link>
                        {canWrite && (
                          <>
                            <button
                              type="button"
                              className="ms-act-icon"
                              title="Edit user"
                              aria-label={`Edit ${member.full_name}`}
                              onClick={() => openEdit(member)}
                            >
                              <i className="fas fa-pen"></i>
                            </button>
                            <button
                              type="button"
                              className="ms-act-icon ms-act-danger"
                              title="Delete user"
                              aria-label={`Delete ${member.full_name}`}
                              onClick={() => { setDeleteError(''); setDeleteTarget(member); }}
                            >
                              <i className="fas fa-trash-can"></i>
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </section>

        {data && rows.length > 0 && (
          <div className="ms-footer">
            <span>
              Showing {rows.length} of {formatNumber(data.total)} · Page {data.page} of {data.pages}
            </span>
            <div className="ms-pager">
              <button type="button" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
                <i className="fas fa-chevron-left"></i> Previous
              </button>
              <span>{data.page}/{data.pages}</span>
              <button type="button" disabled={page >= data.pages} onClick={() => setPage((p) => p + 1)}>
                Next <i className="fas fa-chevron-right"></i>
              </button>
            </div>
          </div>
        )}
      </div>

      {showForm && (
        <div className="modal show d-block" tabIndex="-1" style={{ backgroundColor: 'rgba(0,0,0,0.5)' }}>
          <div className="modal-dialog modal-lg modal-dialog-centered modal-dialog-scrollable">
            <form className="modal-content" onSubmit={submitForm}>
              <div className="modal-header">
                <h5 className="modal-title">{editing ? `Edit ${editing.full_name}` : 'Create app user'}</h5>
                <button type="button" className="btn-close" onClick={() => setShowForm(false)} disabled={formBusy}></button>
              </div>
              <div className="modal-body">
                {formError && <div className="alert alert-danger py-2">{formError}</div>}
                <div className="row g-2">
                  <div className="col-md-6">
                    <label className="form-label">First name</label>
                    <input className="form-control" value={form.first_name} onChange={(e) => setForm({ ...form, first_name: e.target.value })} />
                  </div>
                  <div className="col-md-6">
                    <label className="form-label">Last name</label>
                    <input className="form-control" value={form.last_name} onChange={(e) => setForm({ ...form, last_name: e.target.value })} />
                  </div>
                  <div className="col-md-6">
                    <label className="form-label">Username</label>
                    <input className="form-control" value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} />
                  </div>
                  <div className="col-md-6">
                    <label className="form-label">Email</label>
                    <input type="email" className="form-control" value={form.email} required onChange={(e) => setForm({ ...form, email: e.target.value })} />
                  </div>
                  <div className="col-md-6">
                    <label className="form-label">{editing ? 'New password (optional)' : 'Password'}</label>
                    <input type="password" className="form-control" value={form.password} required={!editing} onChange={(e) => setForm({ ...form, password: e.target.value })} />
                  </div>
                  <div className="col-md-6">
                    <label className="form-label">Birth date</label>
                    <input type="date" className="form-control" value={form.birth_date || ''} onChange={(e) => setForm({ ...form, birth_date: e.target.value })} />
                  </div>
                  <div className="col-md-4">
                    <label className="form-label">Gender</label>
                    <select className="form-select" value={form.gender} onChange={(e) => setForm({ ...form, gender: e.target.value })}>
                      <option value="">Not specified</option>
                      <option value="female">Female</option>
                      <option value="male">Male</option>
                      <option value="other">Other</option>
                    </select>
                  </div>
                  <div className="col-md-4">
                    <label className="form-label">Account type</label>
                    <select className="form-select" value={form.account_type} onChange={(e) => setForm({ ...form, account_type: e.target.value })}>
                      <option value="free">Free</option>
                      <option value="premium">Premium</option>
                      <option value="god_mode">God mode</option>
                    </select>
                  </div>
                  <div className="col-md-4 d-flex align-items-end gap-3">
                    <label className="d-flex align-items-center gap-2 mb-2">
                      <input type="checkbox" checked={form.is_verified} onChange={(e) => setForm({ ...form, is_verified: e.target.checked })} />
                      Verified
                    </label>
                    {editing && (
                      <label className="d-flex align-items-center gap-2 mb-2">
                        <input type="checkbox" checked={form.is_active} onChange={(e) => setForm({ ...form, is_active: e.target.checked })} />
                        Active
                      </label>
                    )}
                  </div>
                  <div className="col-md-6">
                    <label className="form-label">City</label>
                    <input className="form-control" value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} />
                  </div>
                  <div className="col-md-6">
                    <label className="form-label">Country</label>
                    <input className="form-control" value={form.country} onChange={(e) => setForm({ ...form, country: e.target.value })} />
                  </div>
                  <div className="col-12">
                    <label className="form-label">Bio</label>
                    <textarea className="form-control" rows="3" value={form.bio} onChange={(e) => setForm({ ...form, bio: e.target.value })} />
                  </div>
                </div>
              </div>
              <div className="modal-footer">
                <button type="button" className="btn btn-secondary" onClick={() => setShowForm(false)} disabled={formBusy}>Cancel</button>
                <button type="submit" className="btn btn-danger" disabled={formBusy}>
                  {formBusy ? 'Saving...' : editing ? 'Save changes' : 'Create user'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {deleteTarget && (
        <div className="modal show d-block" tabIndex="-1" style={{ backgroundColor: 'rgba(0,0,0,0.5)' }}>
          <div className="modal-dialog modal-dialog-centered">
            <div className="modal-content">
              <div className="modal-header">
                <h5 className="modal-title text-danger">Delete user</h5>
                <button type="button" className="btn-close" onClick={() => setDeleteTarget(null)} disabled={deleteBusy}></button>
              </div>
              <div className="modal-body">
                {deleteError && <div className="alert alert-danger py-2">{deleteError}</div>}
                <p className="mb-2">
                  Delete <strong>{deleteTarget.full_name}</strong> ({deleteTarget.email}) and their related account data? This cannot be undone.
                </p>
                <p className="text-muted small mb-0">For a reversible block, use a ban, restriction, or shadow ban from the user detail page.</p>
              </div>
              <div className="modal-footer">
                <button type="button" className="btn btn-secondary" onClick={() => setDeleteTarget(null)} disabled={deleteBusy}>Cancel</button>
                <button type="button" className="btn btn-danger" onClick={confirmDelete} disabled={deleteBusy}>
                  {deleteBusy ? 'Deleting...' : 'Delete permanently'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </AdminShell>
  );
}
