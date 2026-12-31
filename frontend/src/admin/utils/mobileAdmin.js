export const HAITI_TIMEZONE = 'America/Port-au-Prince';

export const todayInHaiti = () => {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: HAITI_TIMEZONE,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(new Date());
    const pick = (type) => parts.find((part) => part.type === type)?.value;
    return `${pick('year')}-${pick('month')}-${pick('day')}`;
  } catch {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  }
};

export const shiftDate = (isoDate, days) => {
  const date = new Date(`${isoDate}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
};

export const formatNumber = (value) => {
  if (value === null || value === undefined) return '—';
  return new Intl.NumberFormat('en-US').format(Number(value));
};

export const formatDateTime = (value, timeZone = HAITI_TIMEZONE) => {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString('en-US', {
    timeZone,
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
};

export const formatRelative = (value) => {
  if (!value) return 'never';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'unknown';
  const minutes = Math.floor((Date.now() - date.getTime()) / 60000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days}d ago`;
  return `${Math.floor(days / 30)}mo ago`;
};

export const severityClass = (severity) => {
  switch (severity) {
    case 'critical':
      return 'badge bg-danger';
    case 'high':
      return 'badge bg-warning text-dark';
    case 'medium':
      return 'badge bg-info text-dark';
    default:
      return 'badge bg-secondary';
  }
};

export const statusBadgeClass = (value) => {
  switch (value) {
    case 'measured':
      return 'status-pill status-measured';
    case 'estimated':
      return 'status-pill status-estimated';
    default:
      return 'status-pill status-unavailable';
  }
};
