import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Chart as ChartJS,
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  Tooltip,
  Legend,
  Filler,
} from 'chart.js';
import { Line } from 'react-chartjs-2';
import AdminShell from '../components/AdminShell';
import AdminPageSpinner from '../components/AdminPageSpinner';
import { adminRequest, getAdminApiBase } from '../utils/adminApi';
import {
  formatDateTime,
  formatNumber,
  formatRelative,
  shiftDate,
  todayInHaiti,
} from '../utils/mobileAdmin';
import './AdminDashboard.css';
import './AdminDashboardHome.css';

ChartJS.register(CategoryScale, LinearScale, PointElement, LineElement, Tooltip, Legend, Filler);

const API_BASE = getAdminApiBase();

const HEADLINE_CARDS = [
  {
    key: 'mobile_active_users',
    label: 'Active users',
    link: '/admin/members?last_seen=24h',
    helper: 'Opened the app',
    icon: 'fas fa-mobile-screen',
    tone: 'blue',
  },
  {
    key: 'newly_verified_members',
    label: 'New members',
    link: '/admin/members?state=verified',
    helper: 'Verified in period',
    icon: 'fas fa-user-check',
    tone: 'violet',
  },
  {
    key: 'engaged_discoverers',
    label: 'Discoverers',
    link: '/admin/discovery',
    helper: 'Made a decision',
    icon: 'fas fa-compass',
    tone: 'teal',
  },
  {
    key: 'matches_to_conversation',
    label: 'Matches → chat',
    link: '/admin/conversations',
    helper: 'With a first message',
    icon: 'fas fa-comments',
    tone: 'rose',
  },
  {
    key: 'open_critical_safety_cases',
    label: 'Critical cases',
    link: '/admin/safety-queue?severity=critical',
    helper: 'Needs attention',
    icon: 'fas fa-shield-halved',
    tone: 'amber',
  },
];

const RANGE_OPTIONS = [7, 14, 30];

const statusPillClass = (status) => {
  if (status === 'measured') return 'ds-pill-good';
  if (status === 'estimated') return 'ds-pill-watch';
  return 'ds-pill-muted';
};

const severityPillClass = (severity) => {
  if (severity === 'critical') return 'ds-pill-risk';
  if (severity === 'high') return 'ds-pill-watch';
  return 'ds-pill-muted';
};

const renderMetricValue = (metric) => {
  if (!metric || metric.status === 'unavailable' || metric.value === null || metric.value === undefined) return '—';
  return formatNumber(metric.value);
};

export default function AdminOverview() {
  const today = todayInHaiti();
  const [collapsed, setCollapsed] = useState(false);
  const [darkMode, setDarkMode] = useState(() => localStorage.getItem('admin_theme') === 'dark');
  const [dateFrom, setDateFrom] = useState(shiftDate(today, -6));
  const [dateTo, setDateTo] = useState(today);
  const [days, setDays] = useState(14);
  const [environment, setEnvironment] = useState('release');
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [lastUpdated, setLastUpdated] = useState(null);
  const [stale, setStale] = useState(false);

  const fetchOverview = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await adminRequest({
        method: 'get',
        url: `${API_BASE}/overview/`,
        params: { date_from: dateFrom, date_to: dateTo, days, environment },
      });
      setData(res.data);
      setLastUpdated(new Date());
      setStale(false);
    } catch (err) {
      if (err?.response?.status === 401) return;
      setError(err.response?.data?.error || err.message || 'Could not load the overview.');
      setStale(true);
    } finally {
      setLoading(false);
    }
  }, [dateFrom, dateTo, days, environment]);

  useEffect(() => {
    fetchOverview();
  }, [fetchOverview]);

  useEffect(() => {
    const handleRefresh = () => fetchOverview();
    window.addEventListener('admin:refresh-page', handleRefresh);
    return () => window.removeEventListener('admin:refresh-page', handleRefresh);
  }, [fetchOverview]);

  const setQuickRange = (rangeDays) => {
    const end = todayInHaiti();
    setDateFrom(shiftDate(end, -(rangeDays - 1)));
    setDateTo(end);
  };

  const activeRangeDays = useMemo(() => {
    const from = new Date(`${dateFrom}T12:00:00Z`);
    const to = new Date(`${dateTo}T12:00:00Z`);
    if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime())) return null;
    return Math.round((to - from) / 86400000) + 1;
  }, [dateFrom, dateTo]);

  const chartTextColor = darkMode ? '#dbe4f0' : '#334155';
  const chartGridColor = darkMode ? 'rgba(148, 163, 184, 0.18)' : 'rgba(100, 116, 139, 0.16)';

  const trendChart = useMemo(() => {
    if (!data?.trend) return null;
    const labels = data.trend.map((item) => item.date.slice(5));
    const values = data.trend.map((item) => (item.available ? item.active_users : null));
    return {
      labels,
      datasets: [
        {
          label: 'Active users',
          data: values,
          borderColor: '#2563eb',
          backgroundColor: 'rgba(37, 99, 235, 0.12)',
          fill: true,
          tension: 0.3,
          spanGaps: false,
          pointRadius: 2,
          pointHoverRadius: 4,
          borderWidth: 2,
        },
      ],
    };
  }, [data]);

  const trendOptions = useMemo(
    () => ({
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { display: false },
        tooltip: {
          callbacks: {
            label: (ctx) =>
              ctx.parsed.y === null ? 'Unavailable (before instrumentation)' : `${ctx.parsed.y} active users`,
          },
        },
      },
      scales: {
        x: {
          ticks: { color: chartTextColor },
          grid: { color: 'transparent' },
        },
        y: {
          beginAtZero: true,
          ticks: { color: chartTextColor },
          grid: { color: chartGridColor },
        },
      },
    }),
    [chartTextColor, chartGridColor],
  );

  const funnelMax = data?.funnel?.[0]?.count || 0;
  const hasTelemetry = data?.telemetry_started_at;
  const comparison = data?.trend_meta?.comparison;
  const safetySummary = data?.safety_summary?.summary || {};

  return (
    <AdminShell
      pageTitle="Overview"
      collapsed={collapsed}
      setCollapsed={setCollapsed}
      darkMode={darkMode}
      setDarkMode={setDarkMode}
    >
      <div className="dashboard-saas">
        <div className="ds-toolbar">
          <div className="ds-heading">
            <h1>Overview</h1>
            <p>
              {data?.period?.label || `${dateFrom} → ${dateTo}`} · {data?.period?.timezone_label || 'Haiti time'}
              {' '}· {data?.environment_label || environment}
              {lastUpdated ? ` · updated ${formatDateTime(lastUpdated.toISOString())}` : ''}
            </p>
          </div>
          <div className="ds-toolbar-controls">
            <div className="ds-segmented" role="group" aria-label="Date range">
              {RANGE_OPTIONS.map((rangeDays) => (
                <button
                  key={rangeDays}
                  type="button"
                  className={activeRangeDays === rangeDays ? 'active' : ''}
                  onClick={() => setQuickRange(rangeDays)}
                >
                  {rangeDays}D
                </button>
              ))}
            </div>
            <input
              type="date"
              className="ds-date"
              aria-label="From date"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
            />
            <input
              type="date"
              className="ds-date"
              aria-label="To date"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
            />
            <select
              className="ds-date"
              aria-label="Trend length"
              value={days}
              onChange={(e) => setDays(Number(e.target.value))}
            >
              <option value={14}>14-day trend</option>
              <option value={30}>30-day trend</option>
            </select>
            <select
              className="ds-date"
              aria-label="Traffic environment"
              value={environment}
              onChange={(e) => setEnvironment(e.target.value)}
            >
              <option value="release">Release builds</option>
              <option value="all">All environments</option>
              <option value="expo_go">Expo Go</option>
              <option value="development">Development</option>
            </select>
            <button
              type="button"
              className="ds-icon-btn"
              title="Refresh"
              aria-label="Refresh overview"
              onClick={fetchOverview}
              disabled={loading}
            >
              <i className={`fas fa-rotate-right ${loading ? 'fa-spin' : ''}`}></i>
            </button>
          </div>
        </div>

        {stale && !error && (
          <div className="alert alert-warning py-2 small">
            Showing the last loaded data. It may be stale because the latest refresh failed.
          </div>
        )}
        {error && (
          <div className="alert alert-danger py-2 small d-flex justify-content-between align-items-center">
            <span>{error}</span>
            <button className="btn btn-sm btn-outline-danger" onClick={fetchOverview}>
              Retry
            </button>
          </div>
        )}

        {loading && !data ? (
          <AdminPageSpinner label="Loading overview" />
        ) : data ? (
          <>
            {data.alerts?.length > 0 && (
              <section className="ds-alerts">
                {data.alerts.map((alert, index) => (
                  <Link key={index} to={alert.link} className={`ds-alert ds-alert-${alert.level}`}>
                    <i className="fas fa-triangle-exclamation"></i>
                    <span>
                      <strong>{alert.title}</strong>
                      <span>{alert.detail}</span>
                    </span>
                  </Link>
                ))}
              </section>
            )}

            <section className="ds-kpi-grid">
              {HEADLINE_CARDS.map((card) => {
                const metric = data.headline?.[card.key];
                const unavailable =
                  !metric || metric.status === 'unavailable' || metric.value === null || metric.value === undefined;
                const status = metric?.status || 'unknown';
                return (
                  <Link
                    key={card.key}
                    to={card.link}
                    className="ds-kpi"
                    title={metric?.definition || card.helper}
                  >
                    <div className="ds-kpi-top">
                      <span className="ds-kpi-label">{card.label}</span>
                      <span className={`ds-kpi-icon tone-${card.tone}`}>
                        <i className={card.icon}></i>
                      </span>
                    </div>
                    <div className="ds-kpi-value">{renderMetricValue(metric)}</div>
                    <div className="ds-kpi-sub">
                      <span className={`ds-pill ${statusPillClass(status)}`}>{status}</span>
                      {unavailable ? (
                        metric?.gap ? <span>{metric.gap}</span> : <span>{card.helper}</span>
                      ) : (
                        <span>
                          {card.helper}
                          {card.key === 'matches_to_conversation' && metric?.rate !== null && metric?.rate !== undefined
                            ? ` · ${metric.numerator}/${metric.denominator} (${metric.rate}%)`
                            : ''}
                          {metric?.open_overdue_cases > 0 ? ` · ${metric.open_overdue_cases} overdue` : ''}
                        </span>
                      )}
                    </div>
                  </Link>
                );
              })}
            </section>

            <section className="ds-grid-main">
              <div className="ds-card">
                <div className="ds-card-head">
                  <div>
                    <h3 className="ds-card-title">Active users trend</h3>
                    <p className="ds-card-sub">
                      Last {data.trend_meta?.days ?? days} days · {data.trend_meta?.source || 'mobile sessions'} ·{' '}
                      {data.trend_meta?.timezone || 'Haiti time'}
                    </p>
                  </div>
                  {comparison !== null && comparison !== undefined && (
                    <span className={`ds-pill ${comparison >= 0 ? 'ds-pill-good' : 'ds-pill-risk'}`}>
                      {comparison >= 0 ? '+' : ''}
                      {comparison}% vs previous period
                    </span>
                  )}
                </div>
                {!hasTelemetry ? (
                  <div className="ds-empty">
                    <i className="fas fa-circle-info"></i> No mobile session events yet. History starts at the
                    instrumentation release date.
                  </div>
                ) : (
                  <div className="ds-chart-lg">
                    <Line data={trendChart} options={trendOptions} />
                  </div>
                )}
              </div>

              <aside className="ds-side">
                <div className="ds-card">
                  <div className="ds-card-head">
                    <div>
                      <h3 className="ds-card-title">Activation funnel</h3>
                      <p className="ds-card-sub">{data.funnel_meta?.cohort || 'Same signup cohort'}</p>
                    </div>
                  </div>
                  {data.funnel?.[0]?.count === 0 ? (
                    <div className="ds-empty">
                      <i className="fas fa-circle-info"></i> No signups in this period.
                    </div>
                  ) : (
                    <div className="ds-funnel-steps">
                      {(data.funnel || []).map((step) => {
                        const width = funnelMax ? Math.max(2, Math.round((step.count / funnelMax) * 100)) : 0;
                        return (
                          <div key={step.key} className="ds-funnel-step">
                            <div className="ds-funnel-labels">
                              <span>{step.label}</span>
                              <strong>{formatNumber(step.count)}</strong>
                            </div>
                            <div className="ds-funnel-track">
                              <div className="ds-funnel-fill" style={{ width: `${width}%` }} />
                            </div>
                            <div className="ds-funnel-meta">
                              {step.conversion_from_previous !== null && step.conversion_from_previous !== undefined
                                ? `${step.conversion_from_previous}% from previous`
                                : 'Start of funnel'}
                              {step.conversion_from_start !== null && step.conversion_from_start !== undefined
                                ? ` · ${step.conversion_from_start}% from signup`
                                : ''}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </aside>
            </section>

            <section className="ds-grid-2">
              <div className="ds-card">
                <div className="ds-card-head">
                  <div>
                    <h3 className="ds-card-title">Discovery decks</h3>
                    <p className="ds-card-sub">
                      {data.discovery?.source || 'discovery decks'} · {data.discovery?.period || 'current'}
                    </p>
                  </div>
                  <Link to="/admin/discovery" className="ds-link-btn">
                    Open <i className="fas fa-arrow-right"></i>
                  </Link>
                </div>
                <div className="ds-mini-grid">
                  <div>
                    <span className="ds-mini-label">Active decks</span>
                    <strong className="ds-mini-value">{formatNumber(data.discovery?.active_decks)}</strong>
                  </div>
                  <div>
                    <span className="ds-mini-label">Avg assigned</span>
                    <strong className="ds-mini-value">{data.discovery?.avg_assigned ?? '—'}</strong>
                  </div>
                  <div>
                    <span className="ds-mini-label">Initial 20</span>
                    <strong className="ds-mini-value">{formatNumber(data.discovery?.initial_20_assigned)}</strong>
                  </div>
                  <div>
                    <span className="ds-mini-label">Reached 40</span>
                    <strong className="ds-mini-value">{formatNumber(data.discovery?.reached_40)}</strong>
                  </div>
                  <div>
                    <span className="ds-mini-label">5-profile unlocks</span>
                    <strong className="ds-mini-value">{formatNumber(data.discovery?.unlocked_batches)}</strong>
                  </div>
                  <div>
                    <span className="ds-mini-label">No eligible</span>
                    <strong className="ds-mini-value">{formatNumber(data.discovery?.empty_decks)}</strong>
                  </div>
                </div>
                {data.discovery?.gap && <p className="ds-note">{data.discovery.gap}</p>}
              </div>

              <div className="ds-card">
                <div className="ds-card-head">
                  <div>
                    <h3 className="ds-card-title">Safety queue</h3>
                    <p className="ds-card-sub">
                      {safetySummary.pending_reports ?? 0} pending · {safetySummary.overdue_cases ?? 0} overdue ·{' '}
                      {safetySummary.flagged_messages ?? 0} flagged messages
                    </p>
                  </div>
                  <Link to="/admin/safety-queue" className="ds-link-btn">
                    Open <i className="fas fa-arrow-right"></i>
                  </Link>
                </div>
                {data.safety_queue?.length ? (
                  <div className="ds-list">
                    {data.safety_queue.map((item) => (
                      <Link
                        key={item.key}
                        to={`/admin/safety-queue?item=${encodeURIComponent(item.key)}`}
                        className="ds-list-row"
                      >
                        <span className={`ds-pill ${severityPillClass(item.severity)}`}>{item.severity}</span>
                        <span className="ds-list-copy">
                          <strong>{item.title}</strong>
                          <span>
                            {item.subject_name} · {formatRelative(item.created_at)} · {item.next_action}
                          </span>
                        </span>
                      </Link>
                    ))}
                  </div>
                ) : (
                  <div className="ds-empty">
                    <i className="fas fa-circle-check"></i> No open safety items.
                  </div>
                )}
              </div>
            </section>
          </>
        ) : null}
      </div>
    </AdminShell>
  );
}
