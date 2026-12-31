import { useEffect, useState, useCallback } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import AdminShell from '../components/AdminShell';
import AdminPageSpinner from '../components/AdminPageSpinner';
import './AdminDashboard.css';
import './AdminInteractions.css';
import { adminRequest, getAdminApiBase, getAdminAuthToken } from '../utils/adminApi';

const API_BASE = getAdminApiBase();

const TABS = [
  { key: 'views', label: 'Who saw who', icon: 'fas fa-eye' },
  { key: 'likes', label: 'Who liked who', icon: 'fas fa-heart' },
  { key: 'messages', label: 'Who messages who', icon: 'fas fa-comments' },
  { key: 'matches', label: 'Matches', icon: 'fas fa-handshake' },
  { key: 'blocks', label: 'Blocks', icon: 'fas fa-ban' },
];

const initialsOf = (user) => {
  if (!user) return '?';
  const source = (user.name || user.email || '?').trim();
  const parts = source.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return source.slice(0, 2).toUpperCase();
};

function UserCell({ user, showWith = false }) {
  if (!user) return <span className="ix-date">—</span>;
  return (
    <>
      {showWith && <span className="ix-with">with</span>}
      <Link to={`/admin/members/${user.id}`} className="ix-user">
        <span className={`ix-avatar tone-${user.id % 6}`} aria-hidden="true">{initialsOf(user)}</span>
        <span className="ix-user-copy">
          <span className="ix-user-name">{user.name}</span>
          <span className="ix-user-mail">{user.email}</span>
        </span>
      </Link>
    </>
  );
}

function Pagination({ page, pages, onPage }) {
  if (pages <= 1) return null;
  return (
    <div className="ix-pager">
      <button type="button" onClick={() => onPage(page - 1)} disabled={page <= 1} aria-label="Previous page">
        <i className="fas fa-chevron-left" />
      </button>
      <span>{page} / {pages}</span>
      <button type="button" onClick={() => onPage(page + 1)} disabled={page >= pages} aria-label="Next page">
        <i className="fas fa-chevron-right" />
      </button>
    </div>
  );
}

const swipePill = (action) => {
  if (action === 'like') return <span className="ix-pill ix-pill-like">Liked</span>;
  if (action === 'pass') return <span className="ix-pill ix-pill-pass">Passed</span>;
  return <span className="ix-pill ix-pill-view">Viewed</span>;
};

export default function AdminInteractions() {
  const navigate = useNavigate();
  const [activeTab, setActiveTab] = useState('views');
  const [collapsed, setCollapsed] = useState(false);
  const [darkMode, setDarkMode] = useState(() => localStorage.getItem('admin_theme') === 'dark');

  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [data, setData] = useState({ count: 0, pages: 1, results: [] });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    if (darkMode) {
      document.body.classList.add('dark-mode');
      localStorage.setItem('admin_theme', 'dark');
    } else {
      document.body.classList.remove('dark-mode');
      localStorage.setItem('admin_theme', 'light');
    }
  }, [darkMode]);

  const fetchData = useCallback(async (tab, pg, q) => {
    const token = getAdminAuthToken();
    if (!token) { navigate('/admin/login'); return; }
    try {
      setLoading(true);
      setError('');
      const url = tab === 'messages'
        ? `${API_BASE}/conversations/`
        : tab === 'views'
          ? `${API_BASE}/interactions/views/`
          : `${API_BASE}/interactions/${tab}/`;
      const res = await adminRequest({
        method: 'get',
        url,
        params: { page: pg, limit: 20, search: q },
      });
      setData(res.data);
    } catch (err) {
      if (err.response?.status === 401 || err.response?.status === 403) {
        navigate('/admin/login');
      } else {
        setError('Could not load interaction data.');
      }
    } finally {
      setLoading(false);
    }
  }, [navigate]);

  useEffect(() => {
    fetchData(activeTab, page, search);
    // Search only runs on submit, so it is not a dependency here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab, page, fetchData]);

  const handleSearch = (e) => {
    e.preventDefault();
    setPage(1);
    fetchData(activeTab, 1, search);
  };

  const switchTab = (tab) => {
    setActiveTab(tab);
    setPage(1);
    setSearch('');
    setData({ count: 0, pages: 1, results: [] });
  };

  const formatDate = (iso) =>
    iso ? new Date(iso).toLocaleString('en-US', {
      day: '2-digit', month: 'short', year: 'numeric',
      hour: '2-digit', minute: '2-digit',
    }) : '—';

  const activeTabLabel = TABS.find((t) => t.key === activeTab)?.label || '';

  return (
    <AdminShell pageTitle="Interactions" collapsed={collapsed} setCollapsed={setCollapsed} darkMode={darkMode} setDarkMode={setDarkMode}>
      <div className="interactions-saas">
        <div className="ix-toolbar">
          <div className="ix-heading">
            <h1>Interactions</h1>
            <p>Every profile view, like, match, block, and conversation across the app.</p>
          </div>
          <div className="ix-tabs" role="tablist" aria-label="Interaction type">
            {TABS.map((t) => (
              <button
                key={t.key}
                type="button"
                role="tab"
                aria-selected={activeTab === t.key}
                className={`ix-tab${activeTab === t.key ? ' active' : ''}`}
                onClick={() => switchTab(t.key)}
              >
                <i className={t.icon} aria-hidden="true"></i>
                {t.label}
              </button>
            ))}
          </div>
        </div>

        <form className="ix-search-row" onSubmit={handleSearch} role="search">
          <div className="ix-search">
            <i className="fas fa-magnifying-glass" aria-hidden="true"></i>
            <input
              placeholder={`Search ${activeTabLabel.toLowerCase()} by name or email...`}
              aria-label="Search interactions"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <span className="ix-count">
              {data.count} result{data.count !== 1 ? 's' : ''}
            </span>
            <button type="submit" className="ix-search-btn">Search</button>
          </div>
        </form>

        {error && <div className="alert alert-danger py-2 small">{error}</div>}

        <section className="ix-card">
          {loading ? (
            <AdminPageSpinner label="Loading interactions" />
          ) : data.results.length === 0 ? (
            <div className="ix-empty">
              <i className="fas fa-inbox"></i>
              <span>No {activeTabLabel.toLowerCase()} recorded.</span>
            </div>
          ) : (
            <div className="ix-table-scroll">
              <table className="ix-table">
                <thead>
                  <tr>
                    {activeTab === 'views' && (<><th>Viewer</th><th>Viewed</th><th>Action</th><th>Date</th></>)}
                    {activeTab === 'likes' && (<><th>From</th><th>To</th><th>Type</th><th>Date</th></>)}
                    {activeTab === 'messages' && (<><th>Participants</th><th>Messages</th><th>Last message</th><th>Last activity</th></>)}
                    {activeTab === 'matches' && (<><th>User 1</th><th>User 2</th><th>Conversation</th><th>Date</th></>)}
                    {activeTab === 'blocks' && (<><th>Blocker</th><th>Blocked</th><th>Date</th></>)}
                  </tr>
                </thead>
                <tbody>
                  {data.results.map((row) => (
                    <tr key={row.id}>
                      {activeTab === 'views' && (
                        <>
                          <td><UserCell user={row.viewer} /></td>
                          <td><UserCell user={row.viewed} /></td>
                          <td>{swipePill(row.swipe_action)}</td>
                          <td className="ix-date">{formatDate(row.created_at)}</td>
                        </>
                      )}
                      {activeTab === 'likes' && (
                        <>
                          <td><UserCell user={row.from_user} /></td>
                          <td><UserCell user={row.to_user} /></td>
                          <td>
                            {row.type === 'coup_de_coeur'
                              ? <span className="ix-pill ix-pill-coup">Coup de Coeur</span>
                              : <span className="ix-pill ix-pill-like">Like</span>}
                          </td>
                          <td className="ix-date">{formatDate(row.created_at)}</td>
                        </>
                      )}
                      {activeTab === 'messages' && (
                        <>
                          <td>
                            <div className="ix-pair">
                              {(row.participants || []).map((p, idx) => (
                                <UserCell key={p.id} user={p} showWith={idx > 0} />
                              ))}
                            </div>
                          </td>
                          <td className="ix-num">{row.message_count}</td>
                          <td className="ix-msg">
                            {row.last_message ? (
                              <><strong>{row.last_message.sender_name}:</strong> {row.last_message.content || '[attachment]'}</>
                            ) : 'No messages yet'}
                          </td>
                          <td>
                            <div className="ix-date">{formatDate(row.last_message_at || row.updated_at)}</div>
                            <Link to={`/admin/conversations?conversation=${row.id}`} className="ix-open" style={{ marginTop: 4 }}>Open</Link>
                          </td>
                        </>
                      )}
                      {activeTab === 'matches' && (
                        <>
                          <td><UserCell user={row.user1} /></td>
                          <td><UserCell user={row.user2} /></td>
                          <td>
                            {row.has_messages
                              ? <span className="ix-pill ix-pill-good">Messaged</span>
                              : <span className="ix-pill ix-pill-muted">No messages yet</span>}
                          </td>
                          <td className="ix-date">{formatDate(row.created_at)}</td>
                        </>
                      )}
                      {activeTab === 'blocks' && (
                        <>
                          <td><UserCell user={row.blocker} /></td>
                          <td><UserCell user={row.blocked} /></td>
                          <td className="ix-date">{formatDate(row.created_at)}</td>
                        </>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {!loading && data.results.length > 0 && (
          <div className="ix-footer">
            <span>Showing {data.results.length} of {data.count} · Page {page} of {data.pages || 1}</span>
            <Pagination page={page} pages={data.pages} onPage={setPage} />
          </div>
        )}
      </div>
    </AdminShell>
  );
}
