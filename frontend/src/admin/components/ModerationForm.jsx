import { useState } from 'react';
import { adminRequest, getAdminApiBase } from '../utils/adminApi';

const API_BASE = getAdminApiBase();

const ACTION_OPTIONS = [
  { value: 'warning', label: 'Warning', hint: 'Record a warning on the account.' },
  { value: 'restriction', label: 'Restriction (limited account)', hint: 'The user can log in, but cannot use discovery or send messages.' },
  { value: 'shadow_ban', label: 'Shadow ban (hidden profile)', hint: 'The user can log in, but other members do not see the profile.' },
  { value: 'temporary_suspension', label: 'Temporary suspension', hint: 'Blocks login and app access until the duration ends.' },
  { value: 'permanent_ban', label: 'Permanent ban', hint: 'Blocks login and app access until reinstatement.' },
  { value: 'reinstatement', label: 'Reinstatement', hint: 'Lifts every active restriction, limitation, and shadow ban.' },
];
const DURATION_OPTIONAL = new Set(['restriction', 'shadow_ban']);

export default function ModerationForm({ user, caseId = '', canModerate, onDone, defaultAction = 'warning' }) {
  const [actionType, setActionType] = useState(defaultAction);
  const [reason, setReason] = useState('');
  const [durationHours, setDurationHours] = useState('24');
  const [evidenceRef, setEvidenceRef] = useState('');
  const [caseReference, setCaseReference] = useState(caseId || '');
  const [confirmation, setConfirmation] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  if (!user) return null;

  const submit = async (event) => {
    event.preventDefault();
    setError('');
    setNotice('');
    if (!confirmation) {
      setError('Tick the confirmation box before applying a moderation action.');
      return;
    }
    setBusy(true);
    try {
      const payload = {
        user_id: user.id,
        action_type: actionType,
        reason,
        evidence_ref: evidenceRef,
        case_id: caseReference || undefined,
        confirmation: true,
      };
      if (actionType === 'temporary_suspension') {
        payload.duration_hours = Number(durationHours);
      } else if (DURATION_OPTIONAL.has(actionType) && String(durationHours).trim() !== '') {
        payload.duration_hours = Number(durationHours);
      }
      await adminRequest({ method: 'post', url: `${API_BASE}/moderation-actions/`, data: payload });
      setNotice('Moderation action recorded and audited.');
      setReason('');
      setEvidenceRef('');
      setConfirmation(false);
      if (onDone) onDone();
    } catch (err) {
      setError(err.response?.data?.error || err.response?.data?.detail || 'Could not record the action.');
    } finally {
      setBusy(false);
    }
  };

  if (!canModerate) {
    return (
      <div className="admin-note">
        Your role can view this record but cannot apply account restrictions.
      </div>
    );
  }

  return (
    <form className="moderation-form" onSubmit={submit}>
      <div className="row g-2">
        <div className="col-12 col-md-6">
          <label className="form-label">Action</label>
          <select className="form-select form-select-sm" value={actionType} onChange={(e) => setActionType(e.target.value)}>
            {ACTION_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>{option.label}</option>
            ))}
          </select>
          <small className="text-muted">{ACTION_OPTIONS.find((option) => option.value === actionType)?.hint}</small>
        </div>
        {(actionType === 'temporary_suspension' || DURATION_OPTIONAL.has(actionType)) && (
          <div className="col-12 col-md-6">
            <label className="form-label">
              Duration (hours){actionType === 'temporary_suspension' ? '' : ' (optional)'}
            </label>
            <input
              type="number"
              min="1"
              className="form-control form-control-sm"
              value={durationHours}
              onChange={(e) => setDurationHours(e.target.value)}
              required={actionType === 'temporary_suspension'}
            />
          </div>
        )}
        <div className="col-12">
          <label className="form-label">Reason (required)</label>
          <textarea
            className="form-control form-control-sm"
            rows="2"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            required
            placeholder="Describe why this action is taken."
          />
        </div>
        <div className="col-12 col-md-6">
          <label className="form-label">Case ID</label>
          <input className="form-control form-control-sm" value={caseReference} onChange={(e) => setCaseReference(e.target.value)} placeholder="Optional case #" />
        </div>
        <div className="col-12 col-md-6">
          <label className="form-label">Evidence reference</label>
          <input className="form-control form-control-sm" value={evidenceRef} onChange={(e) => setEvidenceRef(e.target.value)} placeholder="Required for bans and suspensions" />
        </div>
        <div className="col-12">
          <label className="d-flex align-items-center gap-2 small">
            <input type="checkbox" checked={confirmation} onChange={(e) => setConfirmation(e.target.checked)} />
            I confirm this action, its reason, and its evidence reference.
          </label>
        </div>
      </div>
      {error && <div className="alert alert-danger py-2 mt-2 mb-0 small">{error}</div>}
      {notice && <div className="alert alert-success py-2 mt-2 mb-0 small">{notice}</div>}
      <button className="btn btn-sm btn-danger mt-2" type="submit" disabled={busy}>
        {busy ? 'Recording...' : 'Apply action'}
      </button>
    </form>
  );
}
