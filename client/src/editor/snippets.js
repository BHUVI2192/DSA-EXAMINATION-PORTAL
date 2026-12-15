// Lightweight code-completion snippets on top of Monaco's built-in word suggestions.
let registered = false;

const S = (label, insertText, detail) => ({ label, insertText, detail, insertTextRules: 4 /* InsertAsSnippet */, kind: 27 /* Snippet */ });

const SNIPPETS = {
  c: [
    S('main', 'int main(void) {\n\t$0\n\treturn 0;\n}', 'main function'),
    S('for', 'for (int ${1:i} = 0; ${1:i} < ${2:n}; ${1:i}++) {\n\t$0\n}', 'for loop'),
    S('while', 'while (${1:cond}) {\n\t$0\n}', 'while loop'),
    S('scanf', 'scanf("%d", &${1:x});', 'read int'),
    S('printf', 'printf("%d\\n", ${1:x});', 'print int'),
    S('struct', 'struct ${1:Name} {\n\t$0\n};', 'struct'),
    S('malloc', '${1:int} *${2:p} = (${1:int} *)malloc(${3:n} * sizeof(${1:int}));', 'malloc'),
  ],
  cpp: [
    S('main', 'int main() {\n\tios::sync_with_stdio(false);\n\tcin.tie(nullptr);\n\t$0\n\treturn 0;\n}', 'main function'),
    S('for', 'for (int ${1:i} = 0; ${1:i} < ${2:n}; ${1:i}++) {\n\t$0\n}', 'for loop'),
    S('while', 'while (${1:cond}) {\n\t$0\n}', 'while loop'),
    S('vector', 'vector<${1:int}> ${2:v}(${3:n});', 'vector'),
    S('cin', 'cin >> ${1:x};', 'read'),
    S('cout', 'cout << ${1:x} << "\\n";', 'print'),
    S('struct', 'struct ${1:Node} {\n\tint ${2:val};\n\t${1:Node} *${3:next};\n};', 'struct'),
    S('queue', 'queue<${1:int}> ${2:q};', 'queue'),
    S('stack', 'stack<${1:int}> ${2:st};', 'stack'),
    S('priority_queue', 'priority_queue<${1:int}, vector<${1:int}>, greater<${1:int}>> ${2:pq};', 'min heap'),
    S('unordered_map', 'unordered_map<${1:int}, ${2:int}> ${3:m};', 'hash map'),
  ],
  java: [
    S('main', 'public static void main(String[] args) throws IOException {\n\t$0\n}', 'main method'),
    S('for', 'for (int ${1:i} = 0; ${1:i} < ${2:n}; ${1:i}++) {\n\t$0\n}', 'for loop'),
    S('while', 'while (${1:cond}) {\n\t$0\n}', 'while loop'),
    S('sc', 'Scanner sc = new Scanner(System.in);', 'scanner'),
    S('sout', 'System.out.println(${1:x});', 'print'),
    S('class', 'static class ${1:Node} {\n\tint ${2:val};\n\t${1:Node} ${3:next};\n}', 'static class'),
    S('ArrayList', 'ArrayList<${1:Integer}> ${2:list} = new ArrayList<>();', 'ArrayList'),
    S('HashMap', 'HashMap<${1:Integer}, ${2:Integer}> ${3:map} = new HashMap<>();', 'HashMap'),
    S('PriorityQueue', 'PriorityQueue<${1:Integer}> ${2:pq} = new PriorityQueue<>();', 'min heap'),
    S('ArrayDeque', 'ArrayDeque<${1:Integer}> ${2:dq} = new ArrayDeque<>();', 'deque'),
  ],
  python: [
    S('def', 'def ${1:name}(${2:args}):\n\t$0', 'function'),
    S('for', 'for ${1:i} in range(${2:n}):\n\t$0', 'for loop'),
    S('while', 'while ${1:cond}:\n\t$0', 'while loop'),
    S('class', 'class ${1:Node}:\n\tdef __init__(self, ${2:val}):\n\t\tself.${2:val} = ${2:val}\n\t\tself.next = None', 'class'),
    S('inputs', 'data = sys.stdin.read().split()', 'read all tokens'),
    S('deque', 'from collections import deque\n${1:q} = deque()', 'deque'),
    S('heapq', 'import heapq\n${1:h} = []\nheapq.heappush(${1:h}, ${2:x})', 'heap'),
    S('defaultdict', 'from collections import defaultdict\n${1:d} = defaultdict(int)', 'defaultdict'),
  ],
};

export function registerSnippets(monaco) {
  if (registered) return;
  registered = true;
  for (const [lang, items] of Object.entries(SNIPPETS)) {
    monaco.languages.registerCompletionItemProvider(lang, {
      provideCompletionItems(model, position) {
        const word = model.getWordUntilPosition(position);
        const range = { startLineNumber: position.lineNumber, endLineNumber: position.lineNumber, startColumn: word.startColumn, endColumn: word.endColumn };
        return { suggestions: items.map((i) => ({ ...i, range })) };
      },
    });
  }
}
