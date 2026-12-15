// Output normalisation: CRLF -> LF, trim each line, collapse whitespace runs,
// ignore trailing blank lines. Comparison is otherwise exact (case-sensitive).
function normalizeOutput(s) {
  if (s == null) return '';
  const lines = String(s)
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((l) => l.trim().replace(/\s+/g, ' '));
  while (lines.length && lines[lines.length - 1] === '') lines.pop();
  return lines.join('\n');
}

const outputsMatch = (actual, expected) => normalizeOutput(actual) === normalizeOutput(expected);

const truncate = (s, n = 2000) => {
  if (s == null) return s;
  const str = String(s);
  return str.length > n ? str.slice(0, n) + '\n...[truncated]' : str;
};

module.exports = { normalizeOutput, outputsMatch, truncate };
