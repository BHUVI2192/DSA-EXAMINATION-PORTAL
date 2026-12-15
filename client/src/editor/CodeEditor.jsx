import Editor from '@monaco-editor/react';
import { MONACO_LANG } from '../utils/format';
import { registerSnippets } from './snippets';
import { Spinner } from '../components/ui';

const OPTIONS = {
  fontSize: 14,
  fontFamily: "'Monaco','Menlo','Consolas','JetBrains Mono',ui-monospace,monospace",
  minimap: { enabled: false },
  automaticLayout: true,
  tabSize: 4,
  insertSpaces: true,
  autoIndent: 'full',
  contextmenu: false, // right-click menu disabled (also blocks Monaco's paste entry)
  quickSuggestions: { other: true, comments: false, strings: false },
  suggestOnTriggerCharacters: true,
  wordBasedSuggestions: 'currentDocument',
  snippetSuggestions: 'inline',
  scrollBeyondLastLine: false,
  lineNumbers: 'on',
  renderLineHighlight: 'line',
  dragAndDrop: false,
  bracketPairColorization: { enabled: true },
  autoClosingBrackets: 'always',
  padding: { top: 8 },
  smoothScrolling: true,
  formatOnPaste: false,
};

export default function CodeEditor({ pathKey, language, value, onChange }) {
  return (
    <Editor
      height="100%"
      theme="light"
      path={`${pathKey}.${language}`}
      language={MONACO_LANG[language]}
      value={value}
      onChange={(v) => onChange(v ?? '')}
      options={OPTIONS}
      beforeMount={registerSnippets}
      loading={<div className="flex items-center gap-2 text-sm text-slate-400"><Spinner className="h-4 w-4" /> Loading editor...</div>}
    />
  );
}
