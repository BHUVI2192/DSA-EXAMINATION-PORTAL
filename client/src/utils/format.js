export const TOPIC_LABELS = {
  ARRAYS: 'Arrays and Dynamic Arrays',
  STRINGS: 'Strings and Structures',
  STACKS: 'Stack Applications',
  QUEUES: 'Queues and Circular Queues',
  LINKED_LISTS: 'Singly and Doubly Linked Lists',
  BINARY_TREES: 'Binary Trees and Traversals',
  BST: 'Binary Search Trees',
  GRAPHS: 'Graphs and Traversals',
  HASHING: 'Hashing',
  PRIORITY_QUEUES: 'Priority Queues / Leftist Trees',
};
export const TOPICS = Object.keys(TOPIC_LABELS);
export const LANGUAGES = { c: 'C', cpp: 'C++', java: 'Java', python: 'Python' };
export const MONACO_LANG = { c: 'c', cpp: 'cpp', java: 'java', python: 'python' };

export const fmtDateTime = (d) => (d ? new Date(d).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '-');
export const fmtTime = (d) => (d ? new Date(d).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '-');

export function fmtClock(totalSeconds) {
  const s = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const p = (n) => String(n).padStart(2, '0');
  return h > 0 ? `${p(h)}:${p(m)}:${p(sec)}` : `${p(m)}:${p(sec)}`;
}

export function timeAgo(d) {
  if (!d) return 'never';
  const s = Math.floor((Date.now() - new Date(d).getTime()) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return `${Math.floor(s / 86400)} d ago`;
}

// datetime-local <-> ISO helpers
export const toLocalInput = (iso) => {
  if (!iso) return '';
  const d = new Date(iso);
  const off = d.getTimezoneOffset();
  return new Date(d.getTime() - off * 60000).toISOString().slice(0, 16);
};
export const fromLocalInput = (v) => (v ? new Date(v).toISOString() : null);

export function downloadText(filename, text, type = 'text/csv') {
  const blob = new Blob([text], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 3000);
}

export const credentialsCsv = (rows) => 'name,usn,password\n' + rows.map((r) => `"${(r.name || '').replace(/"/g, '""')}",${r.usn},${r.password}`).join('\n');
