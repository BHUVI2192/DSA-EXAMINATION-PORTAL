import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { BookOpen, ClipboardList, Code2, LayoutDashboard, LogOut, Users } from 'lucide-react';
import { useAuth } from '../context/AuthContext';

const links = [
  { to: '/admin', label: 'Dashboard', icon: LayoutDashboard, end: true },
  { to: '/admin/students', label: 'Students', icon: Users },
  { to: '/admin/questions', label: 'Question Bank', icon: BookOpen },
  { to: '/admin/exams', label: 'Examinations', icon: ClipboardList },
];

export default function AdminLayout() {
  const { user, logout } = useAuth();
  const nav = useNavigate();
  return (
    <div className="theme-admin flex min-h-full bg-slate-50 text-slate-900">
      <aside className="sticky top-0 hidden h-screen w-60 shrink-0 flex-col border-r border-slate-200 bg-white md:flex">
        <div className="flex items-center gap-2 px-5 py-5">
          <div className="rounded-lg bg-accent-600 p-1.5 text-white"><Code2 className="h-5 w-5" /></div>
          <div>
            <div className="font-mono text-sm font-semibold text-slate-900">DSA Exam Admin</div>
            <div className="text-xs text-slate-500">Control panel</div>
          </div>
        </div>
        <nav className="flex-1 space-y-1 px-3">
          {links.map(({ to, label, icon: Icon, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              className={({ isActive }) => `flex items-center gap-3 rounded-md px-3 py-2 text-sm font-medium ${isActive ? 'bg-blue-50 text-accent-700' : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'}`}
            >
              <Icon className="h-4 w-4" /> {label}
            </NavLink>
          ))}
        </nav>
        <div className="border-t border-slate-200 p-4">
          <div className="mb-1 truncate text-sm font-medium text-slate-800">{user.name}</div>
          <div className="mb-3 truncate text-xs text-slate-500">{user.email}</div>
          <button className="btn-secondary w-full" onClick={async () => { await logout(); nav('/admin/login'); }}>
            <LogOut className="h-4 w-4" /> Sign out
          </button>
        </div>
      </aside>
      <div className="min-w-0 flex-1">
        {/* mobile nav */}
        <div className="flex gap-1 overflow-x-auto border-b border-slate-200 bg-white px-3 py-2 md:hidden">
          {links.map(({ to, label, end }) => (
            <NavLink key={to} to={to} end={end} className={({ isActive }) => `whitespace-nowrap rounded px-3 py-1.5 text-sm font-medium ${isActive ? 'bg-blue-50 text-accent-700' : 'text-slate-600'}`}>
              {label}
            </NavLink>
          ))}
          <button className="ml-auto text-sm text-slate-600" onClick={async () => { await logout(); nav('/admin/login'); }}>Sign out</button>
        </div>
        <main className="mx-auto max-w-7xl p-4 md:p-8">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
