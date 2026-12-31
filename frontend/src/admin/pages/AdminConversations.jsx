import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import AdminShell from '../components/AdminShell';
import AdminPageSpinner from '../components/AdminPageSpinner';
import { adminRequest, getAdminApiBase } from '../utils/adminApi';
import { formatDateTime } from '../utils/mobileAdmin';
import './AdminDashboard.css';
import './AdminConversations.css';

const API_BASE = getAdminApiBase();
const PAGE_SIZE = 50;

const initialsOf = (user) => {
  if (!user) return '?';
  const source = (user.name || user.email || '?').trim();
  const parts = source.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return source.slice(0, 2).toUpperCase();
};

const toneOf = (user) => (user?.id ? user.id % 6 : 0);

export default function AdminConversations() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [collapsed, setCollapsed] = useState(false);
  const [darkMode, setDarkMode] = useState(() => localStorage.getItem('admin_theme') === 'dark');

  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const [list, setList] = useState({ count: 0, pages: 1, results: [] });
  const [loadingList, setLoadingList] = useState(true);
  const [listError, setListError] = useState('');

  const selectedId = searchParams.get('conversation');
  const [thread, setThread] = useState(null);
  const [messages, setMessages] = useState([]);
  const [hasMore, setHasMore] = useState(false);
  const [loadingThread, setLoadingThread] = useState(false);
  const [loadingEarlier, setLoadingEarlier] = useState(false);
  const [threadError, setThreadError] = useState('');
  const [notice, setNotice] = useState('');
  const [threadSearch, setThreadSearch] = useState('');
  const [appliedSearch, setAppliedSearch] = useState('');
  const [updatingThread, setUpdatingThread] = useState(false);
  const bodyRef = useRef(null);

  useEffect(() => {
    if (darkMode) {
      document.body.classList.add('dark-mode');
      localStorage.setItem('admin_theme', 'dark');
    } else {
      document.body.classList.remove('dark-mode');
      localStorage.setItem('admin_theme', 'light');
    }
  }, [darkMode]);

  const fetchList = useCallback(async () => {
    setLoadingList(true);
    setListError('');
    try {
      const res = await adminRequest({
        method: 'get',
        url: `${API_BASE}/conversations/`,
        params: { page, limit: 20, search: q.trim() },
      });
      setList(res.data);
    } catch (err) {
      setListError(err.response?.data?.error || err.message || 'Could not load conversations.');
    } finally {
      setLoadingList(false);
    }
  }, [page, q]);

  useEffect(() => {
    const timer = setTimeout(fetchList, 250);
    return () => clearTimeout(timer);
  }, [fetchList]);

  const scrollToBottom = () => {
    requestAnimationFrame(() => {
      const el = bodyRef.current;
      if (el) el.scrollTop = el.scrollHeight;
    });
  };

  // Wait a moment after typing before searching inside the thread.
  useEffect(() => {
    const timer = setTimeout(() => setAppliedSearch(threadSearch.trim()), 350);
    return () => clearTimeout(timer);
  }, [threadSearch]);

  const fetchThread = useCallback(async (id, search, keepPosition) => {
    if (!id) {
      setThread(null);
      setMessages([]);
      setHasMore(false);
      return;
    }
    if (keepPosition) setUpdatingThread(true);
    else setLoadingThread(true);
    setThreadError('');
    try {
      const res = await adminRequest({
        method: 'get',
        url: `${API_BASE}/conversations/${id}/`,
        params: { limit: PAGE_SIZE, ...(search ? { search } : {}) },
      });
      setThread(res.data);
      setMessages(res.data.messages || []);
      setHasMore(Boolean(res.data.has_more));
      if (keepPosition) {
        const el = bodyRef.current;
        if (el) el.scrollTop = 0;
      } else {
        scrollToBottom();
      }
    } catch (err) {
      setThreadError(err.response?.data?.error || err.message || 'Could not load this conversation.');
      setThread(null);
      setMessages([]);
      setHasMore(false);
    } finally {
      setLoadingThread(false);
      setUpdatingThread(false);
    }
  }, []);

  useEffect(() => {
    fetchThread(selectedId, appliedSearch, Boolean(appliedSearch));
  }, [selectedId, appliedSearch, fetchThread]);

  const loadEarlier = async () => {
    if (!thread || messages.length === 0 || loadingEarlier) return;
    setLoadingEarlier(true);
    setThreadError('');
    const el = bodyRef.current;
    const prevHeight = el ? el.scrollHeight : 0;
    try {
      const res = await adminRequest({
        method: 'get',
        url: `${API_BASE}/conversations/${thread.id}/`,
        params: {
          limit: PAGE_SIZE,
          before_id: messages[0].id,
          ...(appliedSearch ? { search: appliedSearch } : {}),
        },
      });
      setMessages((prev) => [...(res.data.messages || []), ...prev]);
      setHasMore(Boolean(res.data.has_more));
      requestAnimationFrame(() => {
        const node = bodyRef.current;
        if (node) node.scrollTop = node.scrollHeight - prevHeight;
      });
    } catch (err) {
      setThreadError(err.response?.data?.error || err.message || 'Could not load earlier messages.');
    } finally {
      setLoadingEarlier(false);
    }
  };

  const openConversation = (id) => {
    setNotice('');
    setThreadSearch('');
    setAppliedSearch('');
    setSearchParams({ conversation: String(id) });
  };

  const closeConversation = () => {
    setSearchParams({});
    setThread(null);
    setMessages([]);
    setHasMore(false);
    setThreadSearch('');
    setAppliedSearch('');
  };

  const deleteMessage = async (message) => {
    if (!thread) return;
    const reason = window.prompt('Reason for deleting this message (optional):') || '';
    if (!window.confirm('Delete this message from the conversation? This is audited.')) return;
    try {
      await adminRequest({
        method: 'delete',
        url: `${API_BASE}/conversations/${thread.id}/messages/${message.id}/`,
        data: { reason },
      });
      setNotice('Message deleted and audited.');
      await fetchThread(thread.id, appliedSearch, false);
      await fetchList();
    } catch (err) {
      setThreadError(err.response?.data?.error || err.message || 'Could not delete this message.');
    }
  };

  const threadTitle = thread ? thread.participants.map((p) => p.name).join(' & ') : '';
  const matchedCount = thread?.matched_count;

  return (
    <AdminShell pageTitle="Messages" collapsed={collapsed} setCollapsed={setCollapsed} darkMode={darkMode} setDarkMode={setDarkMode}>
      <div className="conv-saas">
        <div className="cv-toolbar">
          <div className="cv-heading">
            <h1>Messages</h1>
            <p>Read every member conversation and moderate individual messages.</p>
          </div>
          <Link to="/admin/interactions" className="cv-btn">
            <i className="fas fa-network-wired"></i> Who messages who
          </Link>
        </div>

        <div className="cv-search-row">
          <div className="cv-search">
            <i className="fas fa-magnifying-glass" aria-hidden="true"></i>
            <input
              placeholder="Search participant name or email"
              aria-label="Search conversations"
              value={q}
              onChange={(e) => { setQ(e.target.value); setPage(1); }}
            />
          </div>
          <span className="cv-count">{list.count} conversation{list.count === 1 ? '' : 's'}</span>
          <button
            type="button"
            className="cv-icon-btn"
            onClick={fetchList}
            disabled={loadingList}
            title="Refresh conversations"
            aria-label="Refresh conversations"
          >
            <i className={`fas fa-rotate-right ${loadingList ? 'fa-spin' : ''}`}></i>
          </button>
        </div>

        {notice && <div className="alert alert-success py-2 small">{notice}</div>}
        {listError && <div className="alert alert-danger py-2 small">{listError}</div>}

        <div className="cv-inbox">
          <div className="cv-pane-left">
            <div className="cv-list-head">
              <span>Conversations</span>
              <div className="cv-pager">
                <button type="button" disabled={page <= 1} onClick={() => setPage((p) => p - 1)} aria-label="Previous page">
                  <i className="fas fa-chevron-left"></i>
                </button>
                <span>{list.page} / {list.pages || 1}</span>
                <button type="button" disabled={page >= (list.pages || 1)} onClick={() => setPage((p) => p + 1)} aria-label="Next page">
                  <i className="fas fa-chevron-right"></i>
                </button>
              </div>
            </div>

            {loadingList && list.results.length === 0 ? (
              <AdminPageSpinner label="Loading conversations" />
            ) : list.results.length === 0 ? (
              <div className="cv-empty">
                <i className="fas fa-inbox"></i>
                <span>No conversations found.</span>
              </div>
            ) : (
              <div className="cv-list">
                {list.results.map((conv) => {
                  const active = String(conv.id) === String(selectedId);
                  const first = conv.participants?.[0];
                  return (
                    <button
                      key={conv.id}
                      type="button"
                      onClick={() => openConversation(conv.id)}
                      className={`cv-item${active ? ' active' : ''}`}
                    >
                      <div className="cv-item-top">
                        <span className={`cv-avatar tone-${toneOf(first)}`} aria-hidden="true">{initialsOf(first)}</span>
                        <span className="cv-item-copy">
                          <span className="cv-item-name">{conv.participants.map((p) => p.name).join(' & ')}</span>
                          <span className="cv-item-mail">{conv.participants.map((p) => p.email).join(' · ')}</span>
                        </span>
                        <span className="cv-msg-count" title={`${conv.message_count} messages`}>{conv.message_count}</span>
                      </div>
                      <div className="cv-item-preview">
                        {conv.last_message ? (
                          <><strong>{conv.last_message.sender_name}:</strong> {conv.last_message.content || '[attachment]'}</>
                        ) : 'No messages yet'}
                      </div>
                      <div className="cv-item-preview" style={{ marginTop: 2, paddingLeft: 40 }}>
                        {formatDateTime(conv.last_message_at || conv.updated_at)}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <div className="cv-pane-right">
            {!selectedId ? (
              <div className="cv-empty">
                <i className="fas fa-comments"></i>
                <strong>Select a conversation</strong>
                <span>Pick a thread on the left to read every message.</span>
              </div>
            ) : loadingThread && !thread ? (
              <AdminPageSpinner label="Loading thread" />
            ) : threadError ? (
              <div className="cv-empty">
                <i className="fas fa-triangle-exclamation"></i>
                <span>{threadError}</span>
              </div>
            ) : thread ? (
              <>
                <div className="cv-thread-head">
                  <div className="cv-thread-id">
                    <span className={`cv-avatar tone-${toneOf(thread.participants?.[0])}`} aria-hidden="true">
                      {initialsOf(thread.participants?.[0])}
                    </span>
                    <div style={{ minWidth: 0 }}>
                      <h2 className="cv-thread-title">{threadTitle}</h2>
                      <p className="cv-thread-sub">
                        {thread.participants.map((p, idx) => (
                          <span key={p.id}>
                            {idx > 0 && ' · '}
                            <Link to={`/admin/members/${p.id}`}>{p.email}</Link>
                          </span>
                        ))}
                        {' · '}#{thread.id} · {thread.message_count} message{thread.message_count === 1 ? '' : 's'}
                      </p>
                    </div>
                  </div>
                  <div className="cv-thread-actions">
                    <div className="cv-thread-search">
                      <i className="fas fa-magnifying-glass" aria-hidden="true"></i>
                      <input
                        placeholder="Search in conversation"
                        aria-label="Search in this conversation"
                        value={threadSearch}
                        onChange={(e) => setThreadSearch(e.target.value)}
                      />
                      {threadSearch && (
                        <button type="button" onClick={() => setThreadSearch('')} aria-label="Clear in-conversation search">
                          <i className="fas fa-xmark"></i>
                        </button>
                      )}
                    </div>
                    <button type="button" className="cv-btn" onClick={closeConversation}>
                      <i className="fas fa-xmark"></i> Close
                    </button>
                  </div>
                </div>

                {appliedSearch && (
                  <div className="cv-search-note">
                    <span>
                      <i className="fas fa-filter me-1"></i>
                      {matchedCount ?? 0} match{matchedCount === 1 ? '' : 'es'} for “{appliedSearch}”
                      {updatingThread ? ' · updating...' : ` · showing the latest ${messages.length}`}
                    </span>
                  </div>
                )}

                <div className="cv-thread-body" ref={bodyRef}>
                  {hasMore && (
                    <button type="button" className="cv-load-earlier" onClick={loadEarlier} disabled={loadingEarlier}>
                      <i className="fas fa-arrow-up"></i>{' '}
                      {loadingEarlier
                        ? 'Loading earlier messages...'
                        : appliedSearch
                          ? 'Load earlier matches'
                          : 'Load earlier messages'}
                    </button>
                  )}

                  {messages.length === 0 ? (
                    <div className="cv-empty">
                      <i className="fas fa-inbox"></i>
                      <span>
                        {appliedSearch
                          ? `No messages match “${appliedSearch}” in this conversation.`
                          : 'No messages in this conversation.'}
                      </span>
                    </div>
                  ) : messages.map((msg) => (
                    <div key={msg.id} className="cv-msg">
                      <span className={`cv-avatar tone-${toneOf(msg.sender)}`} aria-hidden="true">
                        {initialsOf(msg.sender || { name: 'System' })}
                      </span>
                      <div className="cv-msg-bubble">
                        <div className="cv-msg-meta">
                          <strong>{msg.sender?.name || 'System'}</strong>
                          {msg.sender?.email && <span>{msg.sender.email}</span>}
                          <span>{formatDateTime(msg.created_at)}</span>
                        </div>
                        <div className="cv-msg-text">
                          {msg.content || `[${msg.message_type || 'attachment'}]`}
                        </div>
                        {msg.attachment_url && (
                          <a href={msg.attachment_url} target="_blank" rel="noopener noreferrer" className="cv-msg-attach">
                            <i className="fas fa-paperclip me-1"></i> Open attachment
                          </a>
                        )}
                      </div>
                      {thread.capabilities?.moderate && (
                        <button
                          type="button"
                          className="cv-del"
                          onClick={() => deleteMessage(msg)}
                          title="Delete message"
                          aria-label="Delete message"
                        >
                          <i className="fas fa-trash-can"></i>
                        </button>
                      )}
                    </div>
                  ))}

                  {!hasMore && messages.length > PAGE_SIZE && (
                    <div className="cv-thread-end">
                      Start of conversation · {messages.length} of {matchedCount ?? thread.message_count} message
                      {(matchedCount ?? thread.message_count) === 1 ? '' : 's'} shown
                    </div>
                  )}
                </div>
              </>
            ) : null}
          </div>
        </div>
      </div>
    </AdminShell>
  );
}
