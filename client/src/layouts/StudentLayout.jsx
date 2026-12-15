import { Outlet, useNavigate } from 'react-router-dom';
import { Code2, LogOut } from 'lucide-react';
import { useAuth } from '../context/AuthContext';

export default function StudentLayout() {
  const { user, logout } = useAuth();
  const nav = useNavigate();
  return (
    <div className="theme-student min-h-full bg-slate-50 text-slate-900">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-4 py-3">
          <div className="flex items-center gap-2">
            <div className="rounded-lg bg-accent-600 p-1.5 text-white"><Code2 className="h-5 w-5" /></div>
            <span className="font-mono font-semibold text-slate-900">DSA Assessment</span>
          </div>
          <div className="flex items-center gap-4">
            <div className="hidden text-right sm:block">
              <div className="text-sm font-medium text-slate-800">{user.name}</div>
              <div className="font-mono text-xs text-slate-500">{user.usn}</div>
            </div>
            <button className="btn-secondary btn-sm" onClick={async () => { await logout(); nav('/login'); }}>
              <LogOut className="h-4 w-4" /> Sign out
            </button>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-5xl p-4 md:p-8">
        <Outlet />
      </main>
    </div>
  );
}
