import { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import AdminShell from '../components/AdminShell';
import AdminPageSpinner from '../components/AdminPageSpinner';
import ModerationForm from '../components/ModerationForm';
import { adminRequest, getAdminApiBase } from '../utils/adminApi';
import { formatDateTime, formatNumber, formatRelative, severityClass } from '../utils/mobileAdmin';
import './AdminDashboard.css';

const API_BASE = getAdminApiBase();

const TYPE_LABELS = {
  report: 'Report',
  flagged_message: 'Flagged message',
  profile_review: 'Profile review',
};

const CASE_STATUSES = ['open', 'in_progress', 'resolved', 'closed'];
const CASE_PRIORITIES = ['low', 'medium', 'high', 'critical'];

export default function AdminSafetyQueue() {
  const [searchParams] = useSearchParams();
  const [collapsed, setCollapsed] = useState(false);
  const [darkMode, setDarkMode] = useState(() => localStorage.getItem('admin_theme') === 'dark');
  const [type, setType] = useState('all');
  const [severity, setSeverity] = useState(searchParams.get('severity') || 'all');
  const [status, setStatus] = useState('open');
  const [sort, setSort] = useState('severity');
  const [overdue, setOverdue] = useState(searchParams.get('overdue') === '1');
  const [q, setQ] = useState('');
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [selectedKey, setSelectedKey] = useState(searchParams.get('item') || '');
  const [ownerId, setOwnerId] = useState('');
  const [assignNotes, setAssignNotes] = useState('');
  const [caseForm, setCaseForm] = useState({ status: 'open', priority: 'high', due_at: '', final_note: '' });
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState('');
  const [notice, setNotice] = useState('');

  const fetchQueue = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await adminRequest({
        method: 'get',
        url: `${API_BASE}/safety-queue/`,
        params: { type, severity, status, sort, overdue: overdue ? 1 : undefined, q: q.trim() },
      });
      setData(res.data);
    } catch (err) {
      setError(err.response?.data?.error || err.message || 'Could not load the safety queue.');
      setData(null);
    } finally {
      setLoading(false);
    }
  }, [type, severity, status, sort, overdue, q]);

  useEffect(() => {
    const timer = setTimeout(fetchQueue, 200);
    return () => clearTimeout(timer);
  }, [fetchQueue]);

  useEffect(() => {
    const handleRefresh = () => fetchQueue();
    window.addEventListener('admin:refresh-page', handleRefresh);
    return () => window.removeEventListener('admin:refresh-page', handleRefresh);
  }, [fetchQueue]);

  const selected = data?.items?.find((item) => item.key === selectedKey) || null;

  // Reset drawer forms only when the selected item changes.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (selected) {
      setCaseForm({
        status: selected.case_status || 'open',
        priority: selected.priority || 'high',
        due_at: selected.due_at ? selected.due_at.slice(0, 16) : '',
        final_note: '',
      });
      setOwnerId(selected.owner?.id || '');
      setAssignNotes('');
      setActionError('');
      setNotice('');
    }
  }, [selectedKey, selected?.key]);

  const runAction = async (payload, successMessage = 'Action recorded.') => {
    setBusy(true);
    setActionError('');
    setNotice('');
    try {
      await adminRequest({ method: 'post', url: `${API_BASE}/safety-queue/action/`, data: payload });
      setNotice(successMessage);
      await fetchQueue();
    } catch (err) {
      setActionError(err.response?.data?.error || err.message || 'Action failed.');
    } finally {
      setBusy(false);
    }
  };

  const canWrite = data?.viewer?.can_write;
  const canModerate = data?.viewer?.can_moderate;
  const summary = data?.summary?.summary || {};

  return (
    <AdminShell pageTitle="Safety queue" collapsed={collapsed} setCollapsed={setCollapsed} darkMode={darkMode} setDarkMode={setDarkMode}>
      <div className="mobile-admin-header">
        <div>
          <span className="dashboard-panel-kicker">Safety queue</span>
          <h2>Triage reports, flagged messages, and profile reviews</h2>
          <p className="text-muted mb-0">Sorted by severity and age. Assign an owner, record evidence, decide, and follow up.</p>
        </div>
      </div>

      <section className="mobile-mini-grid">
        <div><span>Pending reports</span><strong>{formatNumber(summary.pending_reports)}</strong></div>
        <div><span>Investigating</span><strong>{formatNumber(summary.investigating_reports)}</strong></div>
        <div><span>Open cases</span><strong>{formatNumber(summary.open_cases)}</strong></div>
        <div><span>Overdue cases</span><strong className={summary.overdue_cases ? 'text-danger' : ''}>{formatNumber(summary.overdue_cases)}</strong></div>
        <div><span>Flagged messages</span><strong>{formatNumber(summary.flagged_messages)}</strong></div>
        <div><span>Profile reviews</span><strong>{formatNumber(summary.profile_reviews)}</strong></div>
      </section>

      <section className="dashboard-data-panel mt-3">
        <div className="admin-filter-grid members-filter-grid">
          <div className="admin-search-wrap">
            <i className="fas fa-magnifying-glass"></i>
            <input className="form-control form-control-sm" placeholder="Search subject or title" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          <select className="form-select form-select-sm" value={type} onChange={(e) => setType(e.target.value)} aria-label="Item type">
            <option value="all">All types</option>
            <option value="report">Reports</option>
            <option value="flagged_message">Flagged messages</option>
            <option value="profile_review">Profile reviews</option>
          </select>
          <select className="form-select form-select-sm" value={severity} onChange={(e) => setSeverity(e.target.value)} aria-label="Severity">
            <option value="all">All severity</option>
            <option value="critical">Critical</option>
            <option value="high">High</option>
            <option value="medium">Medium</option>
            <option value="low">Low</option>
          </select>
          <select className="form-select form-select-sm" value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status">
            <option value="open">Open items</option>
            <option value="all">All</option>
          </select>
          <select className="form-select form-select-sm" value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Sort">
            <option value="severity">Severity first</option>
            <option value="age">Oldest first</option>
          </select>
          <label className="d-flex align-items-center gap-2 small mb-0">
            <input type="checkbox" checked={overdue} onChange={(e) => setOverdue(e.target.checked)} />
            Overdue only
          </label>
          <button className="btn btn-sm btn-outline-secondary" onClick={fetchQueue}>Refresh</button>
        </div>
      </section>

      {error && <div className="alert alert-danger mt-3">{error}</div>}

      <section className="dashboard-data-panel mt-3">
        <div className="dashboard-panel-header">
          <div>
            <h3>{data ? `${formatNumber(data.total)} open item(s)` : 'Queue'}</h3>
            <p>Source: {data?.summary?.source || 'server records'} · Timezone: Haiti time (America/Port-au-Prince)</p>
          </div>
        </div>
        {loading && !data ? (
          <AdminPageSpinner label="Loading safety queue" />
        ) : data && data.items.length === 0 ? (
          <div className="admin-empty-state">No safety items match these filters.</div>
        ) : data ? (
          <div className="table-responsive">
            <table className="table admin-table align-middle mb-0">
              <thead>
                <tr>
                  <th>Severity</th>
                  <th>Item</th>
                  <th>Subject</th>
                  <th>Age</th>
                  <th>Status</th>
                  <th>Owner</th>
                  <th>Due</th>
                  <th>Next action</th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((item) => (
                  <tr
                    key={item.key}
                    className={`safety-row ${selectedKey === item.key ? 'is-selected' : ''}`}
                    onClick={() => setSelectedKey(item.key)}
                  >
                    <td><span className={severityClass(item.severity)}>{item.severity}</span></td>
                    <td>
                      <strong>{item.title}</strong>
                      <small className="d-block text-muted">{TYPE_LABELS[item.type] || item.type}{item.repeat_offender ? ' · repeat offender' : ''}</small>
                    </td>
                    <td>
                      {item.subject_user_id ? (
                        <Link to={`/admin/members/${item.subject_user_id}`} onClick={(e) => e.stopPropagation()}>{item.subject_name}</Link>
                      ) : item.subject_name}
                      <small className="d-block text-muted">{item.subject_email}</small>
                    </td>
                    <td>{formatRelative(item.created_at)}</td>
                    <td><span className="badge bg-secondary">{item.status}</span></td>
                    <td>{item.owner?.name || 'Unassigned'}</td>
                    <td className={item.overdue ? 'text-danger' : ''}>{item.due_at ? formatDateTime(item.due_at) : '—'}{item.overdue ? ' (overdue)' : ''}</td>
                    <td>{item.next_action}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
      </section>

      {selected && (
        <div className="safety-drawer-backdrop" onClick={() => setSelectedKey('')}>
          <aside className="safety-drawer" onClick={(e) => e.stopPropagation()}>
            <div className="safety-drawer-header">
              <div>
                <span className="dashboard-panel-kicker">{TYPE_LABELS[selected.type] || selected.type}</span>
                <h3>{selected.title}</h3>
                <div className="d-flex gap-2 flex-wrap align-items-center">
                  <span className={severityClass(selected.severity)}>{selected.severity}</span>
                  <span className="small text-muted">{formatRelative(selected.created_at)} · {selected.next_action}</span>
                </div>
              </div>
              <button className="btn btn-sm btn-outline-secondary" onClick={() => setSelectedKey('')}>Close</button>
            </div>

            {actionError && <div className="alert alert-danger py-2 small">{actionError}</div>}
            {notice && <div className="alert alert-success py-2 small">{notice}</div>}

            <div className="safety-drawer-body">
              <div className="safety-detail-block">
                <h4>Subject</h4>
                <p className="mb-1">
                  {selected.subject_user_id ? (
                    <Link to={`/admin/members/${selected.subject_user_id}`}>{selected.subject_name}</Link>
                  ) : selected.subject_name}
                </p>
                <p className="small text-muted mb-0">{selected.subject_email}</p>
                {selected.reporter_email && <p className="small text-muted mb-0">Reporter: {selected.reporter_email}</p>}
                {selected.description && <p className="small mt-2 mb-0">{selected.description}</p>}
              </div>

              {selected.type === 'flagged_message' && (
                <div className="safety-detail-block">
                  <h4>Flagged content</h4>
                  {selected.sensitive_content ? (
                    <blockquote className="sensitive-message">{selected.sensitive_content}</blockquote>
                  ) : (
                    <p className="small text-muted">Content hidden for your role. A moderator can review it.</p>
                  )}
                  {canWrite && (
                    <div className="d-flex gap-2 mt-2">
                      <button className="btn btn-sm btn-outline-danger" disabled={busy} onClick={() => runAction({ action: 'flagged_action', flag_id: selected.id, decision: 'delete_message', reason: 'Flagged content removed' }, 'Message deleted.')}>Delete message</button>
                      <button className="btn btn-sm btn-outline-secondary" disabled={busy} onClick={() => runAction({ action: 'flagged_action', flag_id: selected.id, decision: 'dismiss', reason: 'No policy violation' }, 'Flag dismissed.')}>Dismiss flag</button>
                    </div>
                  )}
                </div>
              )}

              {selected.type === 'profile_review' && canWrite && (
                <div className="safety-detail-block">
                  <h4>Profile review decision</h4>
                  <div className="d-flex gap-2 flex-wrap">
                    <button className="btn btn-sm btn-outline-success" disabled={busy} onClick={() => runAction({ action: 'profile_review', user_id: selected.subject_user_id, decision: 'clear_photo' }, 'Photo review cleared.')}>Clear photo review</button>
                    <button className="btn btn-sm btn-outline-success" disabled={busy} onClick={() => runAction({ action: 'profile_review', user_id: selected.subject_user_id, decision: 'clear_bio' }, 'Bio review cleared.')}>Clear bio review</button>
                    <button className="btn btn-sm btn-outline-danger" disabled={busy} onClick={() => runAction({ action: 'profile_review', user_id: selected.subject_user_id, decision: 'request_photo', reason: 'Please upload a new profile photo.' }, 'New photo requested.')}>Request new photo</button>
                    <button className="btn btn-sm btn-outline-danger" disabled={busy} onClick={() => runAction({ action: 'profile_review', user_id: selected.subject_user_id, decision: 'request_bio', reason: 'Please update your bio.' }, 'New bio requested.')}>Request bio update</button>
                  </div>
                </div>
              )}

              {(selected.type === 'report' || selected.case_id) && (
                <div className="safety-detail-block">
                  <h4>Case ownership</h4>
                  {canWrite ? (
                    <div className="row g-2">
                      <div className="col-12 col-md-6">
                        <select className="form-select form-select-sm" value={ownerId} onChange={(e) => setOwnerId(e.target.value)} aria-label="Case owner">
                          <option value="">Choose a staff owner</option>
                          {(data.staff || []).map((person) => (
                            <option key={person.id} value={person.id}>{person.name}</option>
                          ))}
                        </select>
                      </div>
                      <div className="col-12 col-md-6">
                        <input className="form-control form-control-sm" placeholder="Assignment note" value={assignNotes} onChange={(e) => setAssignNotes(e.target.value)} />
                      </div>
                      <div className="col-12">
                        <button
                          className="btn btn-sm btn-primary"
                          disabled={busy || !ownerId}
                          onClick={() => runAction({
                            action: 'assign_case',
                            report_id: selected.id,
                            case_id: selected.case_id || undefined,
                            staff_user_id: Number(ownerId),
                            notes: assignNotes,
                          }, 'Owner assigned.')}
                        >
                          {selected.case_id ? 'Reassign case' : 'Create case and assign'}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <p className="small text-muted mb-0">Your role cannot assign cases.</p>
                  )}
                </div>
              )}

              {selected.type === 'report' && selected.case_id && canWrite && (
                <div className="safety-detail-block">
                  <h4>Case status and due time</h4>
                  <div className="row g-2">
                    <div className="col-6">
                      <label className="form-label small">Status</label>
                      <select className="form-select form-select-sm" value={caseForm.status} onChange={(e) => setCaseForm((prev) => ({ ...prev, status: e.target.value }))}>
                        {CASE_STATUSES.map((value) => <option key={value} value={value}>{value}</option>)}
                      </select>
                    </div>
                    <div className="col-6">
                      <label className="form-label small">Priority</label>
                      <select className="form-select form-select-sm" value={caseForm.priority} onChange={(e) => setCaseForm((prev) => ({ ...prev, priority: e.target.value }))}>
                        {CASE_PRIORITIES.map((value) => <option key={value} value={value}>{value}</option>)}
                      </select>
                    </div>
                    <div className="col-12">
                      <label className="form-label small">Due time (local)</label>
                      <input type="datetime-local" className="form-control form-control-sm" value={caseForm.due_at} onChange={(e) => setCaseForm((prev) => ({ ...prev, due_at: e.target.value }))} />
                    </div>
                    <div className="col-12">
                      <label className="form-label small">Action / conclusion</label>
                      <input className="form-control form-control-sm" value={caseForm.final_note} onChange={(e) => setCaseForm((prev) => ({ ...prev, final_note: e.target.value }))} placeholder="Decision note recorded in the case log" />
                    </div>
                    <div className="col-12 d-flex gap-2 flex-wrap">
                      <button
                        className="btn btn-sm btn-primary"
                        disabled={busy}
                        onClick={() => runAction({
                          action: 'update_case',
                          case_id: selected.case_id,
                          status: caseForm.status,
                          priority: caseForm.priority,
                          due_at: caseForm.due_at ? new Date(caseForm.due_at).toISOString() : null,
                          final_note: caseForm.final_note,
                          reason: 'Safety queue update',
                        }, 'Case updated.')}
                      >
                        Save case
                      </button>
                      <button className="btn btn-sm btn-outline-success" disabled={busy} onClick={() => runAction({ action: 'update_report', report_id: selected.id, status: 'resolved', action_taken: caseForm.final_note || 'Resolved from safety queue' }, 'Report resolved.')}>Resolve report</button>
                      <button className="btn btn-sm btn-outline-secondary" disabled={busy} onClick={() => runAction({ action: 'update_report', report_id: selected.id, status: 'dismissed', action_taken: 'Dismissed from safety queue' }, 'Report dismissed.')}>Dismiss report</button>
                    </div>
                  </div>
                </div>
              )}

              {selected.type === 'report' && !selected.case_id && canWrite && (
                <div className="safety-detail-block">
                  <h4>Report decision</h4>
                  <div className="d-flex gap-2">
                    <button className="btn btn-sm btn-outline-success" disabled={busy} onClick={() => runAction({ action: 'update_report', report_id: selected.id, status: 'resolved', action_taken: 'Resolved from safety queue' }, 'Report resolved.')}>Resolve report</button>
                    <button className="btn btn-sm btn-outline-secondary" disabled={busy} onClick={() => runAction({ action: 'update_report', report_id: selected.id, status: 'dismissed', action_taken: 'Dismissed from safety queue' }, 'Report dismissed.')}>Dismiss report</button>
                  </div>
                </div>
              )}

              {selected.subject_user_id && (
                <div className="safety-detail-block">
                  <h4>Account restriction</h4>
                  <ModerationForm
                    user={{ id: selected.subject_user_id, email: selected.subject_email }}
                    caseId={selected.case_id || ''}
                    canModerate={canModerate}
                    defaultAction={selected.type === 'report' ? 'warning' : 'temporary_suspension'}
                    onDone={() => fetchQueue()}
                  />
                </div>
              )}
            </div>
          </aside>
        </div>
      )}
    </AdminShell>
  );
}
