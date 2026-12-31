import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import AdminSidebar from '../components/AdminSidebar';
import AdminTopNav from '../components/AdminTopNav';
import AdminPageSpinner from '../components/AdminPageSpinner';
import './AdminDashboard.css';
import './AdminDashboardHome.css';
import {
  Chart as ChartJS,
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  BarElement,
  ArcElement,
  Tooltip,
  Legend,
} from 'chart.js';
import { Line, Bar, Doughnut } from 'react-chartjs-2';
import { adminRequest, getAdminApiBase, getAdminAuthToken } from '../utils/adminApi';

ChartJS.register(
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  BarElement,
  ArcElement,
  Tooltip,
  Legend
);

const API_BASE = getAdminApiBase();
const ACTIVE_ACTIONS = ['login', 'view', 'like', 'message'];

const formatDateInput = (date) => {
  const yyyy = date.getFullYear();
  const mm = `${date.getMonth() + 1}`.padStart(2, '0');
  const dd = `${date.getDate()}`.padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
};

const formatNumber = (value) => new Intl.NumberFormat('en-US').format(Number(value || 0));
const formatPercentValue = (value, decimals = 1) => `${Number(value || 0).toFixed(decimals)}%`;

export default function AdminDashboard() {
  const navigate = useNavigate();
  const [metrics, setMetrics] = useState(null);
  const [registrationBalance, setRegistrationBalance] = useState({
    women_registered_count: 0,
    men_registered_count: 0,
    other_registered_count: 0,
    women_registered_ratio: 0,
    men_registered_ratio: 0,
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [darkMode, setDarkMode] = useState(() => localStorage.getItem('admin_theme') === 'dark');
  const [activeMenu, setActiveMenu] = useState('dashboard');
  const today = new Date();
  const defaultDateTo = formatDateInput(today);
  const defaultDateFrom = formatDateInput(new Date(today.getFullYear(), today.getMonth(), today.getDate() - 13));
  const [activeUserFilters, setActiveUserFilters] = useState({
    dateFrom: defaultDateFrom,
    dateTo: defaultDateTo,
    actions: ACTIVE_ACTIONS,
  });
  const [activeUsersMetrics, setActiveUsersMetrics] = useState(null);
  const [activeUsersLoading, setActiveUsersLoading] = useState(false);
  const [activeUsersError, setActiveUsersError] = useState('');
  const [analytics, setAnalytics] = useState(null);

  useEffect(() => {
    if (darkMode) {
      document.body.classList.add('dark-mode');
      localStorage.setItem('admin_theme', 'dark');
    } else {
      document.body.classList.remove('dark-mode');
      localStorage.setItem('admin_theme', 'light');
    }
  }, [darkMode]);

  useEffect(() => {
    const token = getAdminAuthToken();
    if (!token) {
      navigate('/admin/login');
      return;
    }

    const fetchDashboard = async () => {
      try {
        setLoading(true);
        const res = await adminRequest({
          method: 'get',
          url: `${API_BASE}/dashboard/`,
        });
        setMetrics(res.data);
        setError('');
        try {
          const analyticsRes = await adminRequest({ method: 'get', url: `${API_BASE}/analytics/` });
          setAnalytics(analyticsRes.data);
        } catch {
          // analytics failure doesn't break the dashboard
        }
      } catch (err) {
        if (err?.authExpired || err.response?.status === 401 || err.response?.status === 403) {
          localStorage.removeItem('admin_access');
          localStorage.removeItem('admin_refresh');
          localStorage.removeItem('admin_email');
          navigate('/admin/login');
          return;
        }
        setError(err.response?.data?.message || err.message || 'Failed to load dashboard data');
      } finally {
        setLoading(false);
      }
    };

    fetchDashboard();

    const handleRefresh = () => {
      fetchDashboard();
    };
    window.addEventListener('admin:refresh-page', handleRefresh);
    return () => window.removeEventListener('admin:refresh-page', handleRefresh);
  }, [navigate]);

  useEffect(() => {
    const token = getAdminAuthToken();
    if (!token) {
      return;
    }

    const fetchRegistrationBalanceFromUsersList = async () => {
      const commonParams = {
        page: 1,
        limit: 1,
        search: '',
        status: 'all',
        user_type: 'app',
        sort: 'newest',
      };

      const [allRes, womenRes, menRes] = await Promise.all([
        adminRequest({
          method: 'get',
          url: `${API_BASE}/users/list/`,
          params: { ...commonParams, gender: 'all' },
        }),
        adminRequest({
          method: 'get',
          url: `${API_BASE}/users/list/`,
          params: { ...commonParams, gender: 'female' },
        }),
        adminRequest({
          method: 'get',
          url: `${API_BASE}/users/list/`,
          params: { ...commonParams, gender: 'male' },
        }),
      ]);

      const total = Number(allRes.data?.total || 0);
      const women = Number(womenRes.data?.total || 0);
      const men = Number(menRes.data?.total || 0);
      const other = Math.max(0, total - women - men);
      const binaryTotal = women + men;

      return {
        women_registered_count: women,
        men_registered_count: men,
        other_registered_count: other,
        women_registered_ratio: binaryTotal ? Number(((women / binaryTotal) * 100).toFixed(1)) : 0,
        men_registered_ratio: binaryTotal ? Number(((men / binaryTotal) * 100).toFixed(1)) : 0,
      };
    };

    const fetchRegistrationBalance = async () => {
      try {
        const res = await adminRequest({
          method: 'get',
          url: `${API_BASE}/dashboard/registration-balance/`,
        });
        const liveBalance = {
          women_registered_count: res.data?.women_registered_count || 0,
          men_registered_count: res.data?.men_registered_count || 0,
          other_registered_count: res.data?.other_registered_count || 0,
          women_registered_ratio: res.data?.women_registered_ratio || 0,
          men_registered_ratio: res.data?.men_registered_ratio || 0,
        };

        const hasRealCounts =
          (liveBalance.women_registered_count || 0) > 0 ||
          (liveBalance.men_registered_count || 0) > 0 ||
          (liveBalance.other_registered_count || 0) > 0;

        if (hasRealCounts) {
          setRegistrationBalance(liveBalance);
          return;
        }

        const fallbackBalance = await fetchRegistrationBalanceFromUsersList();
        setRegistrationBalance(fallbackBalance);
      } catch (err) {
        if (err?.authExpired || err.response?.status === 401 || err.response?.status === 403) {
          localStorage.removeItem('admin_access');
          localStorage.removeItem('admin_refresh');
          localStorage.removeItem('admin_email');
          navigate('/admin/login');
          return;
        }
        try {
          const fallbackBalance = await fetchRegistrationBalanceFromUsersList();
          setRegistrationBalance(fallbackBalance);
        } catch (fallbackErr) {
          console.error('Failed to load registration balance:', fallbackErr);
        }
      }
    };

    fetchRegistrationBalance();
    const handleRefresh = () => {
      fetchRegistrationBalance();
    };
    window.addEventListener('admin:refresh-page', handleRefresh);
    return () => window.removeEventListener('admin:refresh-page', handleRefresh);
  }, [navigate]);

  useEffect(() => {
    const token = getAdminAuthToken();
    if (!token) {
      return;
    }

    const fetchActiveUsersMetrics = async () => {
      try {
        setActiveUsersLoading(true);
        const actionsParam = activeUserFilters.actions.length === ACTIVE_ACTIONS.length
          ? 'all'
          : activeUserFilters.actions.join(',');
        const res = await adminRequest({
          method: 'get',
          url: `${API_BASE}/metrics/active-users/`,
          params: {
            actions: actionsParam,
            date_from: activeUserFilters.dateFrom,
            date_to: activeUserFilters.dateTo,
          },
        });
        setActiveUsersMetrics(res.data);
        setActiveUsersError('');
      } catch (err) {
        if (err?.authExpired || err.response?.status === 401 || err.response?.status === 403) {
          localStorage.removeItem('admin_access');
          localStorage.removeItem('admin_refresh');
          localStorage.removeItem('admin_email');
          navigate('/admin/login');
          return;
        }
        setActiveUsersError(err.response?.data?.detail || err.message || 'Failed to load performance metrics');
      } finally {
        setActiveUsersLoading(false);
      }
    };

    fetchActiveUsersMetrics();
  }, [activeUserFilters, navigate]);

  const handleMenuClick = (menu, path) => {
    setActiveMenu(menu);
    navigate(path);
  };

  const handleActiveFilterDate = (field, value) => {
    setActiveUserFilters((prev) => ({ ...prev, [field]: value }));
  };

  const toggleActionFilter = (action) => {
    setActiveUserFilters((prev) => {
      const exists = prev.actions.includes(action);
      let nextActions = exists
        ? prev.actions.filter((item) => item !== action)
        : [...prev.actions, action];
      if (nextActions.length === 0) {
        nextActions = ACTIVE_ACTIONS;
      }
      return { ...prev, actions: nextActions };
    });
  };

  const setQuickRange = (days) => {
    const end = new Date();
    const start = new Date(end.getFullYear(), end.getMonth(), end.getDate() - (days - 1));
    setActiveUserFilters((prev) => ({
      ...prev,
      dateFrom: formatDateInput(start),
      dateTo: formatDateInput(end),
    }));
  };

  const safeMetrics = metrics || {};
  const activeSeries = activeUsersMetrics?.series || [];
  const activityDaily = activeUsersMetrics?.activity_mix?.daily_unique_users || [];
  const funnelSteps = activeUsersMetrics?.funnel?.steps || [];
  const stickinessRatio = activeUsersMetrics?.stickiness || safeMetrics.stickiness || 0;
  const stickinessPercent = Math.min(100, Math.max(0, Number((stickinessRatio * 100).toFixed(1))));
  const chartTextColor = darkMode ? '#dbe4f0' : '#334155';
  const chartGridColor = darkMode ? 'rgba(148, 163, 184, 0.18)' : 'rgba(100, 116, 139, 0.18)';
  const chartLabels = activeSeries.map((item) => item.date.slice(5));
  const dauWauMauLineData = {
    labels: chartLabels,
    datasets: [
      {
        label: 'DAU',
        data: activeSeries.map((item) => item.dau),
        borderColor: '#ff6b6b',
        backgroundColor: 'rgba(255, 107, 107, 0.18)',
        borderWidth: 3,
        tension: 0.38,
        pointRadius: 2,
        pointHoverRadius: 4,
        fill: false,
      },
      {
        label: 'WAU',
        data: activeSeries.map((item) => item.wau),
        borderColor: '#2563eb',
        backgroundColor: 'rgba(37, 99, 235, 0.18)',
        borderWidth: 2,
        tension: 0.35,
        pointRadius: 0,
        fill: false,
      },
      {
        label: 'MAU',
        data: activeSeries.map((item) => item.mau),
        borderColor: '#0f766e',
        backgroundColor: 'rgba(15, 118, 110, 0.18)',
        borderWidth: 2,
        tension: 0.35,
        pointRadius: 0,
        fill: false,
      },
    ],
  };

  const activityMixData = {
    labels: activityDaily.map((item) => item.date.slice(5)),
    datasets: [
      { label: 'Login', data: activityDaily.map((item) => item.login), backgroundColor: '#1d4ed8', borderRadius: 10 },
      { label: 'Views', data: activityDaily.map((item) => item.view), backgroundColor: '#0ea5e9', borderRadius: 10 },
      { label: 'Likes', data: activityDaily.map((item) => item.like), backgroundColor: '#f43f5e', borderRadius: 10 },
      { label: 'Messages', data: activityDaily.map((item) => item.message), backgroundColor: '#14b8a6', borderRadius: 10 },
    ],
  };

  const funnelData = {
    labels: funnelSteps.map((step) => step.step),
    datasets: [
      {
        label: 'Unique users',
        data: funnelSteps.map((step) => step.users),
        backgroundColor: ['#0f172a', '#2563eb', '#0ea5e9', '#f43f5e'],
        borderRadius: 12,
        borderSkipped: false,
      },
    ],
  };

  const engagementPulseData = {
    labels: ['Likes', 'Passes', 'Matches'],
    datasets: [
      {
        data: [
          safeMetrics.likes_today || 0,
          safeMetrics.passes_today || 0,
          safeMetrics.matches_today || 0,
        ],
        backgroundColor: ['#f43f5e', '#94a3b8', '#14b8a6'],
        borderWidth: 0,
      },
    ],
  };

  const lineOptions = {
    responsive: true,
    maintainAspectRatio: false,
    plugins: {
      legend: { labels: { color: chartTextColor, usePointStyle: true, boxWidth: 10 } },
    },
    scales: {
      x: { ticks: { color: chartTextColor }, grid: { color: chartGridColor } },
      y: { ticks: { color: chartTextColor }, grid: { color: chartGridColor }, beginAtZero: true },
    },
  };

  const stackedBarOptions = {
    responsive: true,
    maintainAspectRatio: false,
    plugins: {
      legend: { labels: { color: chartTextColor, usePointStyle: true, boxWidth: 10 } },
    },
    scales: {
      x: { stacked: true, ticks: { color: chartTextColor }, grid: { color: 'transparent' } },
      y: { stacked: true, beginAtZero: true, ticks: { color: chartTextColor }, grid: { color: chartGridColor } },
    },
  };

  const funnelOptions = {
    indexAxis: 'y',
    responsive: true,
    maintainAspectRatio: false,
    plugins: {
      legend: { display: false },
    },
    scales: {
      x: { ticks: { color: chartTextColor }, grid: { color: chartGridColor }, beginAtZero: true },
      y: { ticks: { color: chartTextColor }, grid: { display: false } },
    },
  };

  const RANGE_OPTIONS = [7, 14, 30, 60, 90];
  const activeRangeDays = (() => {
    const from = new Date(`${activeUserFilters.dateFrom}T12:00:00Z`);
    const to = new Date(`${activeUserFilters.dateTo}T12:00:00Z`);
    if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime())) return null;
    return Math.round((to - from) / 86400000) + 1;
  })();

  const blocksToday = Number(safeMetrics.recent_blocks?.length || 0);
  const riskyPositions = (safeMetrics.position_performance || []).filter((item) => Number(item.pass_rate || 0) >= 65).length;
  const attentionCount = blocksToday + riskyPositions;
  const femaleRatio = Number(analytics?.gender_ratio?.female ?? 0);
  const maleRatio = Number(analytics?.gender_ratio?.male ?? 0);
  const minorityRatio = Math.min(femaleRatio, maleRatio);
  const balanceState = minorityRatio >= 40 ? 'good' : minorityRatio >= 30 ? 'watch' : 'risk';
  const balanceLabel = balanceState === 'good' ? 'Healthy' : balanceState === 'watch' ? 'Watch' : 'At risk';
  const lastSeriesPoint = activeSeries[activeSeries.length - 1];
  const dauLatest = lastSeriesPoint?.dau ?? safeMetrics.active_today ?? 0;

  const kpiCards = [
    {
      label: 'Total users',
      value: formatNumber(safeMetrics.total_users),
      sub: `${formatNumber(safeMetrics.active_today)} active today`,
      icon: 'fas fa-users',
      tone: 'blue',
      onClick: () => navigate('/admin/users'),
    },
    {
      label: 'Active today',
      value: formatNumber(dauLatest),
      sub: `${formatPercentValue(stickinessPercent)} stickiness (DAU/MAU)`,
      icon: 'fas fa-bolt',
      tone: 'violet',
      onClick: () => navigate('/admin/analytics/performance'),
    },
    {
      label: 'Likes today',
      value: formatNumber(safeMetrics.likes_today || 0),
      sub: `${formatNumber(safeMetrics.passes_today || 0)} passes today`,
      icon: 'fas fa-heart',
      tone: 'rose',
      onClick: () => navigate('/admin/swipe-stats'),
    },
    {
      label: 'Matches today',
      value: formatNumber(safeMetrics.matches_today || 0),
      sub: `${formatPercentValue(safeMetrics.match_rate || 0)} match rate`,
      icon: 'fas fa-link',
      tone: 'teal',
      onClick: () => navigate('/admin/matches-today'),
    },
    {
      label: 'Needs attention',
      value: formatNumber(attentionCount),
      sub: `${blocksToday} blocks · ${riskyPositions} feed risk${riskyPositions === 1 ? '' : 's'}`,
      icon: 'fas fa-shield-halved',
      tone: 'amber',
      onClick: () => navigate('/admin/reports'),
    },
  ];

  const shortcuts = [
    { label: 'Users', helper: 'Profiles & access', icon: 'fas fa-user-group', to: '/admin/users' },
    { label: 'Reports', helper: 'Cases & escalations', icon: 'fas fa-flag', to: '/admin/reports' },
    { label: 'Messages', helper: 'Support & inbox', icon: 'fas fa-comments', to: '/admin/messages' },
    { label: 'Waitlist', helper: 'Invites & campaigns', icon: 'fas fa-clipboard-list', to: '/admin/waitlist' },
  ];

  const genderDonutData = {
    labels: ['Women', 'Men'],
    datasets: [
      {
        data: [femaleRatio, maleRatio],
        backgroundColor: ['#fb7185', '#818cf8'],
        borderWidth: 0,
        hoverOffset: 3,
      },
    ],
  };

  const miniDonutOptions = {
    responsive: true,
    maintainAspectRatio: false,
    cutout: '68%',
    plugins: { legend: { display: false } },
  };

  return (
    <div className={`admin-dashboard ${sidebarCollapsed ? 'sidebar-collapsed' : ''}`}>
      <AdminSidebar collapsed={sidebarCollapsed} setCollapsed={setSidebarCollapsed} activeMenu={activeMenu} onMenuClick={handleMenuClick} />
      <main className="admin-main">
        <AdminTopNav darkMode={darkMode} setDarkMode={setDarkMode} pageTitle="Dashboard" />

        <div className="admin-page-shell dashboard-saas">
          <div className="ds-toolbar">
            <div className="ds-heading">
              <h1>Overview</h1>
              <p>
                {activeUserFilters.dateFrom} → {activeUserFilters.dateTo}
                {activeRangeDays ? ` · ${activeRangeDays} days` : ''}
              </p>
            </div>
            <div className="ds-toolbar-controls">
              <div className="ds-segmented" role="group" aria-label="Date range">
                {RANGE_OPTIONS.map((days) => (
                  <button
                    key={days}
                    type="button"
                    className={activeRangeDays === days ? 'active' : ''}
                    onClick={() => setQuickRange(days)}
                  >
                    {days}D
                  </button>
                ))}
              </div>
              <input
                type="date"
                className="ds-date"
                aria-label="From date"
                value={activeUserFilters.dateFrom}
                max={activeUserFilters.dateTo}
                onChange={(e) => handleActiveFilterDate('dateFrom', e.target.value)}
              />
              <input
                type="date"
                className="ds-date"
                aria-label="To date"
                value={activeUserFilters.dateTo}
                min={activeUserFilters.dateFrom}
                onChange={(e) => handleActiveFilterDate('dateTo', e.target.value)}
              />
              <button
                type="button"
                className="ds-icon-btn"
                title="Refresh"
                aria-label="Refresh dashboard"
                onClick={() => window.dispatchEvent(new Event('admin:refresh-page'))}
              >
                <i className="fas fa-rotate-right"></i>
              </button>
              {(loading || activeUsersLoading) && (
                <span className="ds-refreshing">
                  <i className="fas fa-circle-notch fa-spin"></i> Updating
                </span>
              )}
            </div>
          </div>

          {error && (
            <div className="alert alert-danger mb-0">
              <i className="fas fa-exclamation-triangle me-2"></i>
              {error}
            </div>
          )}

          {loading && !metrics ? (
            <AdminPageSpinner label="Loading dashboard..." />
          ) : (
            <>
              <section className="ds-kpi-grid">
                {kpiCards.map((card) => (
                  <button key={card.label} type="button" className="ds-kpi" onClick={card.onClick}>
                    <div className="ds-kpi-top">
                      <span className="ds-kpi-label">{card.label}</span>
                      <span className={`ds-kpi-icon tone-${card.tone}`}>
                        <i className={card.icon}></i>
                      </span>
                    </div>
                    <div className="ds-kpi-value">{card.value}</div>
                    <div className="ds-kpi-sub">{card.sub}</div>
                  </button>
                ))}
              </section>

              <section className="ds-grid-main">
                <div className="ds-card">
                  <div className="ds-card-head">
                    <div>
                      <h3 className="ds-card-title">Active users</h3>
                      <p className="ds-card-sub">DAU · WAU · MAU</p>
                    </div>
                    <div className="ds-chip-row" aria-label="Actions included">
                      {ACTIVE_ACTIONS.map((action) => (
                        <button
                          key={action}
                          type="button"
                          className={`ds-chip ${activeUserFilters.actions.includes(action) ? 'active' : ''}`}
                          onClick={() => toggleActionFilter(action)}
                        >
                          {action}
                        </button>
                      ))}
                    </div>
                  </div>
                  {activeUsersError && (
                    <div className="alert alert-danger py-2 small">
                      <i className="fas fa-exclamation-triangle me-2"></i>
                      {activeUsersError}
                    </div>
                  )}
                  <div className="ds-chart-lg">
                    <Line data={dauWauMauLineData} options={lineOptions} />
                  </div>
                </div>

                <aside className="ds-side">
                  <div className="ds-card">
                    <div className="ds-card-head">
                      <div>
                        <h3 className="ds-card-title">Gender balance</h3>
                        <p className="ds-card-sub">{formatNumber(safeMetrics.total_users)} registered</p>
                      </div>
                      <span className={`ds-pill ds-pill-${balanceState}`}>{balanceLabel}</span>
                    </div>
                    {analytics?.gender_ratio ? (
                      <div className="ds-donut-wrap">
                        <div className="ds-donut">
                          <Doughnut data={genderDonutData} options={miniDonutOptions} />
                        </div>
                        <div className="ds-legend">
                          <div className="ds-legend-row">
                            <span className="ds-legend-name">
                              <span className="ds-dot" style={{ background: '#fb7185' }}></span>Women
                            </span>
                            <strong>
                              {femaleRatio}% · {formatNumber(registrationBalance.women_registered_count)}
                            </strong>
                          </div>
                          <div className="ds-legend-row">
                            <span className="ds-legend-name">
                              <span className="ds-dot" style={{ background: '#818cf8' }}></span>Men
                            </span>
                            <strong>
                              {maleRatio}% · {formatNumber(registrationBalance.men_registered_count)}
                            </strong>
                          </div>
                          {registrationBalance.other_registered_count > 0 && (
                            <div className="ds-legend-row">
                              <span className="ds-legend-name">
                                <span className="ds-dot" style={{ background: '#cbd5e1' }}></span>Other
                              </span>
                              <strong>{formatNumber(registrationBalance.other_registered_count)}</strong>
                            </div>
                          )}
                        </div>
                      </div>
                    ) : (
                      <div className="ds-empty">
                        <i className="fas fa-circle-info"></i> No gender data yet.
                      </div>
                    )}
                  </div>

                  <div className="ds-card">
                    <div className="ds-card-head">
                      <div>
                        <h3 className="ds-card-title">Today’s pulse</h3>
                        <p className="ds-card-sub">{formatPercentValue(safeMetrics.match_rate || 0)} match rate</p>
                      </div>
                    </div>
                    <div className="ds-donut-wrap">
                      <div className="ds-donut">
                        <Doughnut data={engagementPulseData} options={miniDonutOptions} />
                      </div>
                      <div className="ds-legend">
                        <div className="ds-legend-row">
                          <span className="ds-legend-name">
                            <span className="ds-dot" style={{ background: '#f43f5e' }}></span>Likes
                          </span>
                          <strong>{formatNumber(safeMetrics.likes_today || 0)}</strong>
                        </div>
                        <div className="ds-legend-row">
                          <span className="ds-legend-name">
                            <span className="ds-dot" style={{ background: '#94a3b8' }}></span>Passes
                          </span>
                          <strong>{formatNumber(safeMetrics.passes_today || 0)}</strong>
                        </div>
                        <div className="ds-legend-row">
                          <span className="ds-legend-name">
                            <span className="ds-dot" style={{ background: '#14b8a6' }}></span>Matches
                          </span>
                          <strong>{formatNumber(safeMetrics.matches_today || 0)}</strong>
                        </div>
                      </div>
                    </div>
                  </div>
                </aside>
              </section>

              <section className="ds-grid-2">
                <div className="ds-card">
                  <div className="ds-card-head">
                    <div>
                      <h3 className="ds-card-title">Activity mix</h3>
                      <p className="ds-card-sub">Daily unique users by action</p>
                    </div>
                  </div>
                  <div className="ds-chart-md">
                    <Bar data={activityMixData} options={stackedBarOptions} />
                  </div>
                </div>

                <div className="ds-card">
                  <div className="ds-card-head">
                    <div>
                      <h3 className="ds-card-title">Conversion funnel</h3>
                      <p className="ds-card-sub">Unique users per step</p>
                    </div>
                  </div>
                  <div className="ds-chart-sm">
                    <Bar data={funnelData} options={funnelOptions} />
                  </div>
                  <div className="ds-funnel-rows">
                    {funnelSteps.map((step) => (
                      <div key={step.step} className="ds-funnel-row">
                        <strong>{step.step}</strong>
                        <span>
                          {formatNumber(step.users)} users · {step.conversion_from_previous}%
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </section>

              <section className="ds-quality-grid">
                <div className="ds-stat">
                  <div className="ds-stat-label">Avg user score</div>
                  <div className="ds-stat-value">{Number(safeMetrics.avg_user_score || 0).toFixed(1)}</div>
                </div>
                <div className="ds-stat">
                  <div className="ds-stat-label">Avg trust score</div>
                  <div className="ds-stat-value">{Number(safeMetrics.avg_trust_score || 0).toFixed(1)}</div>
                </div>
                <div className="ds-stat">
                  <div className="ds-stat-label">Avg ranking score</div>
                  <div className="ds-stat-value">{Number(safeMetrics.avg_ranking_score || 0).toFixed(1)}</div>
                </div>
                <div className="ds-stat">
                  <div className="ds-stat-label">Top-slot like rate</div>
                  <div className="ds-stat-value">{formatPercentValue(safeMetrics.position1_like_rate || 0)}</div>
                </div>
              </section>

              <section className="ds-grid-3">
                <div className="ds-card">
                  <div className="ds-card-head">
                    <div>
                      <h3 className="ds-card-title">Recent blocks</h3>
                      <p className="ds-card-sub">Latest trust events</p>
                    </div>
                  </div>
                  {safeMetrics.recent_blocks?.length > 0 ? (
                    <div className="ds-list">
                      {safeMetrics.recent_blocks.slice(0, 5).map((block) => (
                        <button
                          key={block.id}
                          type="button"
                          className="ds-list-row"
                          onClick={() => navigate(`/admin/users/detail/${block.blocker_id}`)}
                        >
                          <span className="ds-list-avatar">{(block.blocker_name || '?').charAt(0).toUpperCase()}</span>
                          <span className="ds-list-copy">
                            <strong>{block.blocker_name}</strong>
                            <span>Blocked {block.blocked_name}</span>
                          </span>
                          <span className="ds-list-meta">{new Date(block.created_at).toLocaleDateString()}</span>
                        </button>
                      ))}
                    </div>
                  ) : (
                    <div className="ds-empty">
                      <i className="fas fa-circle-check"></i> No blocks recorded.
                    </div>
                  )}
                </div>

                <div className="ds-card">
                  <div className="ds-card-head">
                    <div>
                      <h3 className="ds-card-title">Top profiles</h3>
                      <p className="ds-card-sub">By like rate</p>
                    </div>
                  </div>
                  {safeMetrics.top_performing_profiles?.length > 0 ? (
                    <div className="ds-list">
                      {safeMetrics.top_performing_profiles.slice(0, 5).map((profile, index) => (
                        <div key={profile.user_id} className="ds-list-row">
                          <span className="ds-list-avatar">{index + 1}</span>
                          <span className="ds-list-copy">
                            <strong>{profile.user_email}</strong>
                            <span>{formatNumber(profile.impressions)} impressions</span>
                          </span>
                          <span className="ds-list-meta">{profile.like_rate}%</span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="ds-empty">
                      <i className="fas fa-chart-line"></i> No ranking data yet.
                    </div>
                  )}
                </div>

                <div className="ds-card">
                  <div className="ds-card-head">
                    <div>
                      <h3 className="ds-card-title">Shortcuts</h3>
                      <p className="ds-card-sub">Most used sections</p>
                    </div>
                  </div>
                  <div className="ds-shortcuts">
                    {shortcuts.map((action) => (
                      <button key={action.label} type="button" className="ds-shortcut" onClick={() => navigate(action.to)}>
                        <span className="ds-shortcut-icon">
                          <i className={action.icon}></i>
                        </span>
                        <span>
                          <strong>{action.label}</strong>
                          <span>{action.helper}</span>
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              </section>
            </>
          )}
        </div>
      </main>
    </div>
  );
}
