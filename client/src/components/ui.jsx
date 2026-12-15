import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Info, Loader2, X, XCircle } from 'lucide-react';

export function Spinner({ className = '' }) {
  return <Loader2 className={`animate-spin ${className || 'h-5 w-5'}`} />;
}

export function PageLoader({ label = 'Loading...' }) {
  return (
    <div className="flex h-full min-h-[40vh] items-center justify-center gap-3 text-slate-500">
      <Spinner /> {label}
    </div>
  );
}

export function ErrorBox({ message, onRetry }) {
  if (!message) return null;
  return (
    <div className="flex items-start gap-3 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">
      <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
      <div className="flex-1">{message}</div>
      {onRetry && (
        <button className="font-medium underline" onClick={onRetry}>
          Retry
        </button>
      )}
    </div>
  );
}

const TONES = {
  gray: 'bg-slate-100 text-slate-700',
  green: 'bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-200',
  red: 'bg-red-50 text-red-700 ring-1 ring-inset ring-red-200',
  amber: 'bg-amber-50 text-amber-800 ring-1 ring-inset ring-amber-200',
  blue: 'bg-blue-50 text-blue-700 ring-1 ring-inset ring-blue-200',
  purple: 'bg-indigo-50 text-indigo-700 ring-1 ring-inset ring-indigo-200',
};
export function Badge({ tone = 'gray', children }) {
  return <span className={`badge ${TONES[tone]}`}>{children}</span>;
}

export const statusTone = (s) =>
  ({
    NOT_STARTED: 'gray', IN_PROGRESS: 'blue', SUBMITTED: 'green', EXPIRED: 'amber', TERMINATED: 'red',
    DRAFT: 'gray', PUBLISHED: 'purple', RUNNING: 'green', STOPPED: 'amber',
    ACCEPTED: 'green', PARTIAL: 'amber', WRONG_ANSWER: 'red', COMPILATION_ERROR: 'red', RUNTIME_ERROR: 'red', TIME_LIMIT_EXCEEDED: 'amber',
    PASSED: 'green', RAN: 'blue',
  }[s] || 'gray');

export function StatusBadge({ status }) {
  return <Badge tone={statusTone(status)}>{String(status || '').replace(/_/g, ' ')}</Badge>;
}

export function StatCard({ icon: Icon, label, value, tone = 'text-accent-600', sub }) {
  return (
    <div className="card p-4">
      <div className="flex items-center justify-between">
        <span className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</span>
        {Icon && <Icon className={`h-4 w-4 ${tone}`} />}
      </div>
      <div className="mt-2 text-2xl font-semibold text-slate-900">{value}</div>
      {sub && <div className="mt-1 text-xs text-slate-500">{sub}</div>}
    </div>
  );
}

export function Modal({ open, onClose, title, children, wide = false, footer }) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e) => e.key === 'Escape' && onClose && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-slate-900/40 p-4 pt-12" onMouseDown={(e) => e.target === e.currentTarget && onClose && onClose()}>
      <div className={`w-full ${wide ? 'max-w-4xl' : 'max-w-lg'} rounded-xl border border-slate-200 bg-white shadow-xl`}>
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3">
          <h3 className="text-base font-semibold text-slate-900">{title}</h3>
          {onClose && (
            <button onClick={onClose} className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700" aria-label="Close">
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
        <div className="px-5 py-4">{children}</div>
        {footer && <div className="flex justify-end gap-2 border-t border-slate-800 px-5 py-3">{footer}</div>}
      </div>
    </div>
  );
}

export function ConfirmDialog({ open, title, message, confirmLabel = 'Confirm', danger = false, busy = false, onConfirm, onCancel }) {
  return (
    <Modal
      open={open}
      onClose={busy ? undefined : onCancel}
      title={title}
      footer={
        <>
          <button className="btn-secondary" onClick={onCancel} disabled={busy}>
            Cancel
          </button>
          <button className={danger ? 'btn-danger' : 'btn-primary'} onClick={onConfirm} disabled={busy}>
            {busy && <Spinner className="h-4 w-4" />} {confirmLabel}
          </button>
        </>
      }
    >
      <div className="flex gap-3 text-sm text-slate-300">
        <AlertTriangle className={`h-5 w-5 shrink-0 ${danger ? 'text-red-400' : 'text-amber-400'}`} />
        <div>{message}</div>
      </div>
    </Modal>
  );
}

// ---- toasts
const ToastCtx = createContext(() => {});
export const useToast = () => useContext(ToastCtx);

export function ToastProvider({ children }) {
  const [items, setItems] = useState([]);
  const push = useCallback((message, tone = 'info') => {
    const id = Math.random().toString(36).slice(2);
    setItems((s) => [...s, { id, message, tone }]);
    setTimeout(() => setItems((s) => s.filter((x) => x.id !== id)), 5000);
  }, []);
  const icon = { info: Info, success: CheckCircle2, error: XCircle, warn: AlertTriangle };
  const color = { info: 'text-sky-400', success: 'text-emerald-400', error: 'text-red-400', warn: 'text-amber-400' };
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="pointer-events-none fixed bottom-4 right-4 z-[100] flex w-80 flex-col gap-2">
        {items.map((t) => {
          const Icon = icon[t.tone] || Info;
          return (
            <div key={t.id} className="pointer-events-auto flex gap-2 rounded-lg border border-slate-700 bg-slate-900 p-3 text-sm shadow-xl">
              <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${color[t.tone]}`} />
              <span className="text-slate-200">{t.message}</span>
            </div>
          );
        })}
      </div>
    </ToastCtx.Provider>
  );
}

export function Field({ label, children, hint }) {
  return (
    <label className="block">
      <span className="label">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-slate-500">{hint}</span>}
    </label>
  );
}

export function EmptyState({ icon: Icon, title, children }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 py-12 text-center text-slate-400">
      {Icon && <Icon className="h-8 w-8 text-slate-600" />}
      <div className="font-medium text-slate-300">{title}</div>
      {children}
    </div>
  );
}
