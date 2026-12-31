import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import AdminShell from '../components/AdminShell';
import AdminPageSpinner from '../components/AdminPageSpinner';
import ModerationForm from '../components/ModerationForm';
import { adminRequest, getAdminApiBase } from '../utils/adminApi';
import { formatDateTime, formatNumber, formatRelative } from '../utils/mobileAdmin';
import './AdminDashboard.css';
import './AdminMemberDetail.css';

const API_BASE = getAdminApiBase();

const TIMELINE_ICONS = {
  signup: 'fa-user-plus',
  restriction: 'fa-ban',
  discovery_decision: 'fa-heart',
  match: 'fa-link',
  report: 'fa-flag',
  conversation: 'fa-comments',
  app_session: 'fa-mobile-screen',
  audit: 'fa-clipboard-list',
};

const COUNT_ITEMS = [
  { key: 'profiles_viewed', label: 'Profiles viewed' },
  { key: 'profile_views_received', label: 'Views received' },
  { key: 'likes_sent', label: 'Likes sent' },
  { key: 'likes_received', label: 'Likes received' },
  { key: 'passes_sent', label: 'Passes sent' },
  { key: 'matches', label: 'Matches' },
  { key: 'conversations', label: 'Conversations' },
  { key: 'messages_sent', label: 'Messages sent' },
  { key: 'reports_received', label: 'Reports received', danger: true },
  { key: 'open_cases', label: 'Open cases', danger: true },
];

const EMPTY_EDIT = {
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

const prettyWord = (value) => {
  if (!value) return '';
  const text = String(value).replace(/[_-]+/g, ' ').trim();
  return text.charAt(0).toUpperCase() + text.slice(1);
};

const stateInfoOf = (member, sanction) => {
  if (sanction) {
    const type = sanction.action_type;
    const tone = type === 'shadow_ban' ? 'dark' : type === 'restriction' ? 'warn' : 'danger';
    return { label: sanction.action_type_label || type, tone };
  }
  if (member && !member.is_active) return { label: 'Inactive', tone: 'danger' };
  return { label: 'Active', tone: 'good' };
};

export default function AdminMemberDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [collapsed, setCollapsed] = useState(false);
  const [darkMode, setDarkMode] = useState(() => localStorage.getItem('admin_theme') === 'dark');
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [includeSensitive, setIncludeSensitive] = useState(false);
  const [busySensitive, setBusySensitive] = useState(false);

  const [showEdit, setShowEdit] = useState(false);
  const [editForm, setEditForm] = useState(EMPTY_EDIT);
  const [editBusy, setEditBusy] = useState(false);
  const [editError, setEditError] = useState('');
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState('');
  const [reviewReason, setReviewReason] = useState('');
  const [reviewBusy, setReviewBusy] = useState('');
  const [reviewNotice, setReviewNotice] = useState('');
  const [reviewError, setReviewError] = useState('');

  const fetchMember = useCallback(async (sensitive = includeSensitive) => {
    setLoading(true);
    setError('');
    try {
      const res = await adminRequest({
        method: 'get',
        url: `${API_BASE}/members/${id}/`,
        params: sensitive ? { include_sensitive: 1 } : {},
      });
      setData(res.data);
    } catch (err) {
      setError(err.response?.data?.error || err.message || 'Could not load this member.');
      setData(null);
    } finally {
      setLoading(false);
      setBusySensitive(false);
    }
  }, [id, includeSensitive]);

  useEffect(() => {
    fetchMember(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  useEffect(() => {
    const handleRefresh = () => fetchMember(includeSensitive);
    window.addEventListener('admin:refresh-page', handleRefresh);
    return () => window.removeEventListener('admin:refresh-page', handleRefresh);
  }, [fetchMember, includeSensitive]);

  const unlockSensitive = () => {
    setBusySensitive(true);
    setIncludeSensitive(true);
    fetchMember(true);
  };

  const openEdit = () => {
    const member = data?.member;
    if (!member) return;
    setEditForm({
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
    setEditError('');
    setShowEdit(true);
  };

  const submitEdit = async (event) => {
    event.preventDefault();
    setEditError('');
    setEditBusy(true);
    try {
      const payload = { ...editForm };
      if (!payload.password) delete payload.password;
      payload.birth_date = payload.birth_date || null;
      await adminRequest({ method: 'patch', url: `${API_BASE}/members/${id}/`, data: payload });
      setShowEdit(false);
      await fetchMember(includeSensitive);
    } catch (err) {
      setEditError(err.response?.data?.error || err.message || 'Could not save this user.');
    } finally {
      setEditBusy(false);
    }
  };

  const deleteMember = async () => {
    if (!window.confirm('Delete this user permanently and remove their account data? This cannot be undone.')) return;
    setDeleteBusy(true);
    setDeleteError('');
    try {
      await adminRequest({ method: 'delete', url: `${API_BASE}/members/${id}/` });
      navigate('/admin/members');
    } catch (err) {
      setDeleteError(err.response?.data?.error || err.message || 'Could not delete this user.');
    } finally {
      setDeleteBusy(false);
    }
  };

  const member = data?.member;
  const counts = data?.counts;
  const canWrite = Boolean(data?.capabilities?.members_write);
  const canProfileReview = Boolean(data?.capabilities?.safety_write);
  const preview = data?.app_preview;
  const info = stateInfoOf(member, data?.sanction);

  const runProfileReview = async (decision, fallbackMessage) => {
    if (!member) return;
    setReviewBusy(decision);
    setReviewError('');
    setReviewNotice('');
    try {
      await adminRequest({
        method: 'post',
        url: `${API_BASE}/safety-queue/action/`,
        data: {
          action: 'profile_review',
          user_id: member.id,
          decision,
          reason: reviewReason.trim() || undefined,
        },
      });
      setReviewNotice(fallbackMessage);
      setReviewReason('');
      fetchMember(includeSensitive);
    } catch (err) {
      setReviewError(err.response?.data?.error || err.message || 'Could not update the profile review.');
    } finally {
      setReviewBusy('');
    }
  };

  const renderWhoTable = (rows, firstLabel, emptyText) => {
    if (!rows || rows.length === 0) {
      return <div className="md-empty">{emptyText}</div>;
    }
    return (
      <div className="md-table-wrap md-scroll">
        <table className="md-table">
          <thead>
            <tr><th>{firstLabel}</th><th>Action</th><th>When</th></tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id}>
                <td>
                  <Link to={`/admin/members/${row.user.id}`}>{row.user.name}</Link>
                  <span className="md-sub">{row.user.email}</span>
                </td>
                <td>{row.swipe_action || 'view'}</td>
                <td className="md-when">{formatDateTime(row.created_at)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  };

  return (
    <AdminShell pageTitle="Member detail" collapsed={collapsed} setCollapsed={setCollapsed} darkMode={darkMode} setDarkMode={setDarkMode}>
      <div className="member-saas">
        <div className="md-topbar">
          <Link to="/admin/members" className="md-back">
            <i className="fas fa-arrow-left"></i> Members
          </Link>
          {member && canWrite && (
            <div className="md-topbar-actions">
              <button type="button" className="md-btn" onClick={openEdit}>
                <i className="fas fa-pen"></i> Edit user
              </button>
              <button type="button" className="md-btn md-btn-danger" onClick={deleteMember} disabled={deleteBusy}>
                <i className="fas fa-trash-can"></i> {deleteBusy ? 'Deleting...' : 'Delete'}
              </button>
            </div>
          )}
        </div>

        {error && <div className="alert alert-danger py-2 small">{error}</div>}
        {deleteError && <div className="alert alert-danger py-2 small">{deleteError}</div>}

        {loading && !data ? (
          <AdminPageSpinner label="Loading member" />
        ) : member ? (
          <>
            <section className="md-card md-hero">
              <div className="md-hero-main">
                {member.profile_photo_url ? (
                  <img src={member.profile_photo_url} alt="" className="md-avatar" />
                ) : (
                  <div className="md-avatar md-avatar-fallback">{member.full_name.slice(0, 1).toUpperCase()}</div>
                )}
                <div className="md-hero-copy">
                  <div className="md-hero-line">
                    <h1 className="md-name">{member.full_name}</h1>
                    <span className={`md-pill md-pill-${info.tone}`}>{info.label}</span>
                    <span className={`md-pill ${member.is_verified ? 'md-pill-good' : 'md-pill-muted'}`}>
                      {member.is_verified ? 'Verified' : 'Pending'}
                    </span>
                    <span className="md-pill md-pill-info">Profile {formatNumber(member.profile_completion_percent)}%</span>
                  </div>
                  <p className="md-email">{member.email}</p>
                </div>
              </div>
              <div className="md-meta">
                <span title={member.last_seen_source || ''}>
                  <i className="far fa-calendar"></i> Joined {formatDateTime(member.date_joined)}
                </span>
                <span title={member.last_seen_source || ''}>
                  <i className="far fa-clock"></i> Last seen {formatRelative(member.last_seen_at)}
                </span>
                <span>
                  <i className="fas fa-mobile-screen"></i>
                  {member.platform ? `${member.platform} · ${member.app_version || '?'}` : 'No app activity'}
                </span>
                <span>
                  <i className="fas fa-user-shield"></i> {prettyWord(data.role || 'member')}
                </span>
              </div>
            </section>

            {data.sanction && (
              <div className="md-sanction">
                <i className="fas fa-triangle-exclamation"></i>
                <div>
                  <strong>Active moderation: {data.sanction.action_type_label}</strong>
                  <p>{data.sanction.reason}</p>
                  <small>
                    Expires: {data.sanction.expires_at ? formatDateTime(data.sanction.expires_at) : 'no expiry'} ·
                    Case: {data.sanction.case_id || '—'} · Evidence: {data.sanction.evidence_ref || '—'}
                  </small>
                </div>
              </div>
            )}

            <section className="md-stats">
              {COUNT_ITEMS.map((item) => {
                const value = counts?.[item.key];
                const isDanger = item.danger && Number(value) > 0;
                return (
                  <div key={item.key} className={`md-stat${isDanger ? ' md-stat-danger' : ''}`}>
                    <span>{item.label}</span>
                    <strong>{formatNumber(value)}</strong>
                  </div>
                );
              })}
            </section>

            <section className="md-grid">
              <div className="md-stack">
                <div className="md-card">
                  <div className="md-card-head">
                    <div>
                      <span className="md-kicker">App preview</span>
                      <h2 className="md-card-title">How this profile appears in the app</h2>
                    </div>
                  </div>
                  {preview ? (
                    <div className="md-preview">
                      <div className="md-phone">
                        <div className="md-phone-media">
                          {preview.profile_photo_url ? (
                            <img src={preview.profile_photo_url} alt="" />
                          ) : (
                            <div className="md-phone-empty">No photo</div>
                          )}
                          <div className="md-phone-overlay">
                            <div className="md-phone-name">
                              {preview.full_name}{preview.age ? `, ${preview.age}` : ''}
                            </div>
                            <div className="md-phone-loc">
                              {[preview.city, preview.country].filter(Boolean).join(', ') || 'Location not set'}
                            </div>
                          </div>
                        </div>
                        <div className="md-phone-body">
                          <div className="md-phone-bio">{preview.bio || 'No bio yet.'}</div>
                          {preview.career && <div className="md-phone-line">Career: {preview.career}</div>}
                          {preview.education && <div className="md-phone-line">Education: {preview.education}</div>}
                          {preview.hobbies && <div className="md-phone-line">Hobbies: {preview.hobbies}</div>}
                          {preview.passions && <div className="md-phone-line">Passions: {preview.passions}</div>}
                        </div>
                      </div>
                      <div className="md-preview-side">
                        <div className="md-detail-list">
                          <div className="md-detail-row"><span>Account type</span><strong>{preview.account_type || 'free'}</strong></div>
                          <div className="md-detail-row"><span>Verified</span><strong>{preview.is_verified ? 'Yes' : 'No'}</strong></div>
                          <div className="md-detail-row"><span>Photos</span><strong>{formatNumber((preview.photos || []).length)}</strong></div>
                          <div className="md-detail-row"><span>Height</span><strong>{preview.height || '—'}</strong></div>
                        </div>
                        {(preview.photos || []).length > 1 && (
                          <div className="md-photos">
                            {preview.photos.map((url) => (
                              <a key={url} href={url} target="_blank" rel="noopener noreferrer">
                                <img src={url} alt="" />
                              </a>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  ) : (
                    <div className="md-empty">No preview data available.</div>
                  )}
                </div>

                <div className="md-card">
                  <div className="md-card-head">
                    <div>
                      <span className="md-kicker">Conversation content</span>
                      <h2 className="md-card-title">Counts first, content gated</h2>
                    </div>
                  </div>
                  <div className="md-detail-list" style={{ marginBottom: 10 }}>
                    <div className="md-detail-row"><span>Conversations</span><strong>{formatNumber(data.conversations?.count)}</strong></div>
                    <div className="md-detail-row"><span>With first message</span><strong>{formatNumber(data.conversations?.with_first_message)}</strong></div>
                    <div className="md-detail-row"><span>With reply</span><strong>{formatNumber(data.conversations?.with_reply)}</strong></div>
                  </div>
                  {data.conversations?.notice && <p className="md-note" style={{ marginBottom: 8 }}>{data.conversations.notice}</p>}
                  {!data.conversations?.sensitive_unlocked ? (
                    data.conversations?.can_read_sensitive ? (
                      <button type="button" className="md-btn md-btn-danger" onClick={unlockSensitive} disabled={busySensitive}>
                        {busySensitive ? 'Loading...' : 'Show message content for this request'}
                      </button>
                    ) : (
                      <p className="md-note">Your role cannot open message content here. Moderators can open all threads in Messages.</p>
                    )
                  ) : (
                    <div className="md-msgs">
                      {(data.conversations?.messages || []).length === 0 ? (
                        <div className="md-empty">No user messages in these conversations.</div>
                      ) : (
                        data.conversations.messages.map((msg) => (
                          <div key={msg.id} className="md-msg">
                            <small>#{msg.conversation_id} · sender {msg.sender_id} · {formatDateTime(msg.created_at)}</small>
                            <div>{msg.content}</div>
                          </div>
                        ))
                      )}
                    </div>
                  )}
                </div>

                <div className="md-card">
                  <div className="md-card-head">
                    <div>
                      <span className="md-kicker">Single timeline</span>
                      <h2 className="md-card-title">Signup, discovery, matches, reports, restrictions</h2>
                    </div>
                  </div>
                  {data.timeline?.length ? (
                    <div className="md-timeline">
                      {data.timeline.map((event, index) => (
                        <div key={`${event.type}-${index}`} className={`md-tl-item timeline-${event.type}`}>
                          <div className="md-tl-icon">
                            <i className={`fas ${TIMELINE_ICONS[event.type] || 'fa-circle'}`}></i>
                          </div>
                          <div className="md-tl-body">
                            <div className="md-tl-top">
                              <strong>{event.title}</strong>
                              <small>{formatDateTime(event.at)}</small>
                            </div>
                            {event.detail && <p>{event.detail}</p>}
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="md-empty">No timeline events yet.</div>
                  )}
                </div>
              </div>

              <div className="md-stack">
                <div className="md-card">
                  <div className="md-card-head">
                    <div>
                      <span className="md-kicker">Profile review</span>
                      <h2 className="md-card-title">Ask for a profile change</h2>
                      <p className="md-card-sub">
                        Blocks discovery on the app until the user uploads a new photo or updates the bio. The user can still log in.
                      </p>
                    </div>
                  </div>
                  <div className="md-pills" style={{ marginBottom: 10 }}>
                    <span className={`md-pill ${member.photo_review_required ? 'md-pill-warn' : 'md-pill-good'}`}>
                      Photo {member.photo_review_required ? 'change requested' : 'ok'}
                    </span>
                    <span className={`md-pill ${member.bio_review_required ? 'md-pill-warn' : 'md-pill-good'}`}>
                      Bio {member.bio_review_required ? 'change requested' : 'ok'}
                    </span>
                  </div>
                  {canProfileReview ? (
                    <>
                      <input
                        className="md-field"
                        value={reviewReason}
                        onChange={(event) => setReviewReason(event.target.value)}
                        placeholder="Message shown to the user (optional, uses the default text)"
                        maxLength={255}
                      />
                      <div className="md-btn-row">
                        <button
                          type="button"
                          className="md-btn md-btn-warn"
                          disabled={Boolean(reviewBusy)}
                          onClick={() => runProfileReview('request_photo', 'New photo requested.')}
                        >
                          {reviewBusy === 'request_photo' ? 'Saving...' : 'Request new photo'}
                        </button>
                        <button
                          type="button"
                          className="md-btn md-btn-warn"
                          disabled={Boolean(reviewBusy)}
                          onClick={() => runProfileReview('request_bio', 'Bio update requested.')}
                        >
                          {reviewBusy === 'request_bio' ? 'Saving...' : 'Request bio update'}
                        </button>
                        {member.photo_review_required && (
                          <button
                            type="button"
                            className="md-btn md-btn-good"
                            disabled={Boolean(reviewBusy)}
                            onClick={() => runProfileReview('clear_photo', 'Photo review cleared.')}
                          >
                            Clear photo review
                          </button>
                        )}
                        {member.bio_review_required && (
                          <button
                            type="button"
                            className="md-btn md-btn-good"
                            disabled={Boolean(reviewBusy)}
                            onClick={() => runProfileReview('clear_bio', 'Bio review cleared.')}
                          >
                            Clear bio review
                          </button>
                        )}
                      </div>
                    </>
                  ) : (
                    <p className="md-note">Your role can view this record but cannot request profile changes.</p>
                  )}
                  {reviewError && <div className="alert alert-danger py-2 mt-2 mb-0 small">{reviewError}</div>}
                  {reviewNotice && <div className="alert alert-success py-2 mt-2 mb-0 small">{reviewNotice}</div>}
                </div>

                <div className="md-card">
                  <div className="md-card-head">
                    <div>
                      <span className="md-kicker">Moderation</span>
                      <h2 className="md-card-title">Account actions</h2>
                      <p className="md-card-sub">
                        Ban, shadow ban, restriction, suspension, warning, or reinstatement. Every action needs a reason and confirmation.
                      </p>
                    </div>
                  </div>
                  <ModerationForm
                    user={member}
                    canModerate={data.capabilities?.moderation_write}
                    onDone={() => fetchMember(includeSensitive)}
                  />
                  {data.moderation_actions?.length > 0 && (
                    <div className="md-history">
                      <h3 className="md-history-title">History</h3>
                      {data.moderation_actions.map((action) => (
                        <div key={action.id} className="md-history-item">
                          <div className="md-history-top">
                            <strong>{action.action_type_label}</strong>
                            {action.is_reversed && <span className="md-pill md-pill-muted">reversed</span>}
                            {action.expires_at && (
                              <span className="md-history-meta">expires {formatDateTime(action.expires_at)}</span>
                            )}
                          </div>
                          <div className="md-history-meta">
                            {formatDateTime(action.created_at)} · {action.actor_name}
                          </div>
                          <div>{action.reason}</div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </section>

            <section className="md-grid-2">
              <div className="md-card">
                <div className="md-card-head">
                  <div>
                    <span className="md-kicker">Who saw who</span>
                    <h2 className="md-card-title">Profiles this user saw</h2>
                  </div>
                  <Link to="/admin/interactions" className="md-btn">All views</Link>
                </div>
                {renderWhoTable(data.viewed_profiles, 'Viewed', 'No profile views recorded for this user.')}
              </div>
              <div className="md-card">
                <div className="md-card-head">
                  <div>
                    <span className="md-kicker">Who saw who</span>
                    <h2 className="md-card-title">Users who saw this profile</h2>
                  </div>
                </div>
                {renderWhoTable(data.profile_viewers, 'Viewer', 'No one has viewed this profile yet.')}
              </div>
            </section>

            <section className="md-grid-2">
              <div className="md-card">
                <div className="md-card-head">
                  <div>
                    <span className="md-kicker">Who liked who</span>
                    <h2 className="md-card-title">Likes sent</h2>
                  </div>
                </div>
                {renderWhoTable(data.likes_sent, 'To', 'No likes sent.')}
              </div>
              <div className="md-card">
                <div className="md-card-head">
                  <div>
                    <span className="md-kicker">Who liked who</span>
                    <h2 className="md-card-title">Likes received</h2>
                  </div>
                </div>
                {renderWhoTable(data.likes_received, 'From', 'No likes received.')}
              </div>
            </section>

            <section className="md-card">
              <div className="md-card-head">
                <div>
                  <span className="md-kicker">Who messages who</span>
                  <h2 className="md-card-title">Conversations for this user</h2>
                </div>
                <Link to="/admin/conversations" className="md-btn">Open Messages</Link>
              </div>
              {(data.conversation_list || []).length === 0 ? (
                <div className="md-empty">No conversations yet.</div>
              ) : (
                <div className="md-table-wrap md-scroll">
                  <table className="md-table">
                    <thead>
                      <tr><th>With</th><th>Messages</th><th>Last message</th><th>Last activity</th><th></th></tr>
                    </thead>
                    <tbody>
                      {data.conversation_list.map((row) => (
                        <tr key={row.id}>
                          <td>
                            <Link to={`/admin/members/${row.other_user.id}`}>{row.other_user.name}</Link>
                            <span className="md-sub">{row.other_user.email}</span>
                          </td>
                          <td>{formatNumber(row.message_count)}</td>
                          <td>{row.last_message || '—'}</td>
                          <td className="md-when">{formatDateTime(row.last_message_at)}</td>
                          <td style={{ textAlign: 'right' }}>
                            <Link to={`/admin/conversations?conversation=${row.id}`} className="md-btn">Open</Link>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </>
        ) : null}
      </div>

      {showEdit && member && (
        <div className="modal show d-block" tabIndex="-1" style={{ backgroundColor: 'rgba(0,0,0,0.5)' }}>
          <div className="modal-dialog modal-lg modal-dialog-centered modal-dialog-scrollable">
            <form className="modal-content" onSubmit={submitEdit}>
              <div className="modal-header">
                <h5 className="modal-title">Edit {member.full_name}</h5>
                <button type="button" className="btn-close" onClick={() => setShowEdit(false)} disabled={editBusy}></button>
              </div>
              <div className="modal-body">
                {editError && <div className="alert alert-danger py-2">{editError}</div>}
                <div className="row g-2">
                  <div className="col-md-6">
                    <label className="form-label">First name</label>
                    <input className="form-control" value={editForm.first_name} onChange={(e) => setEditForm({ ...editForm, first_name: e.target.value })} />
                  </div>
                  <div className="col-md-6">
                    <label className="form-label">Last name</label>
                    <input className="form-control" value={editForm.last_name} onChange={(e) => setEditForm({ ...editForm, last_name: e.target.value })} />
                  </div>
                  <div className="col-md-6">
                    <label className="form-label">Username</label>
                    <input className="form-control" value={editForm.username} onChange={(e) => setEditForm({ ...editForm, username: e.target.value })} />
                  </div>
                  <div className="col-md-6">
                    <label className="form-label">Email</label>
                    <input type="email" className="form-control" value={editForm.email} onChange={(e) => setEditForm({ ...editForm, email: e.target.value })} />
                  </div>
                  <div className="col-md-6">
                    <label className="form-label">New password (optional)</label>
                    <input type="password" className="form-control" value={editForm.password} onChange={(e) => setEditForm({ ...editForm, password: e.target.value })} />
                  </div>
                  <div className="col-md-6">
                    <label className="form-label">Birth date</label>
                    <input type="date" className="form-control" value={editForm.birth_date || ''} onChange={(e) => setEditForm({ ...editForm, birth_date: e.target.value })} />
                  </div>
                  <div className="col-md-4">
                    <label className="form-label">Gender</label>
                    <select className="form-select" value={editForm.gender} onChange={(e) => setEditForm({ ...editForm, gender: e.target.value })}>
                      <option value="">Not specified</option>
                      <option value="female">Female</option>
                      <option value="male">Male</option>
                      <option value="other">Other</option>
                    </select>
                  </div>
                  <div className="col-md-4">
                    <label className="form-label">Account type</label>
                    <select className="form-select" value={editForm.account_type} onChange={(e) => setEditForm({ ...editForm, account_type: e.target.value })}>
                      <option value="free">Free</option>
                      <option value="premium">Premium</option>
                      <option value="god_mode">God mode</option>
                    </select>
                  </div>
                  <div className="col-md-4 d-flex align-items-end gap-3">
                    <label className="d-flex align-items-center gap-2 mb-2">
                      <input type="checkbox" checked={editForm.is_verified} onChange={(e) => setEditForm({ ...editForm, is_verified: e.target.checked })} />
                      Verified
                    </label>
                    <label className="d-flex align-items-center gap-2 mb-2">
                      <input type="checkbox" checked={editForm.is_active} onChange={(e) => setEditForm({ ...editForm, is_active: e.target.checked })} />
                      Active
                    </label>
                  </div>
                  <div className="col-md-6">
                    <label className="form-label">City</label>
                    <input className="form-control" value={editForm.city} onChange={(e) => setEditForm({ ...editForm, city: e.target.value })} />
                  </div>
                  <div className="col-md-6">
                    <label className="form-label">Country</label>
                    <input className="form-control" value={editForm.country} onChange={(e) => setEditForm({ ...editForm, country: e.target.value })} />
                  </div>
                  <div className="col-12">
                    <label className="form-label">Bio</label>
                    <textarea className="form-control" rows="3" value={editForm.bio} onChange={(e) => setEditForm({ ...editForm, bio: e.target.value })} />
                  </div>
                </div>
              </div>
              <div className="modal-footer">
                <button type="button" className="btn btn-secondary" onClick={() => setShowEdit(false)} disabled={editBusy}>Cancel</button>
                <button type="submit" className="btn btn-danger" disabled={editBusy}>{editBusy ? 'Saving...' : 'Save changes'}</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </AdminShell>
  );
}
