/**
 * Initial 15-question bank (2+1+2+1+2+2+1+2+1+1 per topic).
 * Every question has: a static sample test (public), a parameterised public test, and hidden
 * parameterised tests (normal / edge / large). Inputs differ per student (seeded generator);
 * expected outputs come from the reference solution (Python 3) executed in Judge0.
 * Admin can edit everything from the dashboard.
 */
const S = (input, expectedOutput, o = {}) => ({ kind: 'STATIC', input, expectedOutput, isPublic: true, category: 'sample', weight: 1, ...o });
const T = (lines, o = {}) => ({ kind: 'TEMPLATE', template: { lines }, isPublic: false, category: 'normal', weight: 1, ...o });
const I = (v, min, max) => ({ type: 'int', var: v, min, max });
const ARR = (len, min, max, extra = {}) => ({ type: 'intArray', length: len, min, max, ...extra });
const OPS = (count, ops, extra = {}) => ({ type: 'ops', count, ops, ...extra });

const questions = [
  // ------------------------------------------------------------------ ARRAYS (2)
  {
    title: 'Second Largest Distinct Element',
    topic: 'ARRAYS',
    difficulty: 'MEDIUM',
    statement: 'Given an array of N integers, print the second largest DISTINCT value in the array. If the array has fewer than two distinct values, print -1.',
    inputFormat: 'First line: integer N.\nSecond line: N space-separated integers.',
    outputFormat: 'A single integer.',
    constraints: '1 <= N <= 1000\n-10^6 <= A[i] <= 10^6',
    sampleInput: '5\n10 20 20 5 15\n',
    sampleOutput: '15\n',
    notes: 'Sample: distinct values are 20, 15, 10, 5 so the answer is 15. Edge cases: N = 1 and arrays with all equal elements print -1.',
    reference: `import sys
d = sys.stdin.read().split()
n = int(d[0])
a = sorted(set(int(x) for x in d[1:1 + n]), reverse=True)
print(a[1] if len(a) > 1 else -1)
`,
    tests: [
      S('5\n10 20 20 5 15\n', '15\n'),
      T([I('n', 4, 8), ARR('n', -20, 20)], { isPublic: true }),
      T([I('n', 10, 40), ARR('n', -1000, 1000)]),
      T([I('n', 1, 2), ARR('n', 0, 1)], { category: 'edge' }),
      T([I('n', 5, 12), ARR('n', -2, 2)], { category: 'edge' }),
      T([I('n', 500, 1000), ARR('n', -1000000, 1000000)], { category: 'large' }),
    ],
  },
  {
    title: 'Rotate Array Right by K',
    topic: 'ARRAYS',
    difficulty: 'MEDIUM',
    statement: 'Rotate an array of N integers to the RIGHT by K positions and print the resulting array. A right rotation by 1 moves the last element to the front.',
    inputFormat: 'First line: two integers N and K.\nSecond line: N space-separated integers.',
    outputFormat: 'N space-separated integers: the rotated array.',
    constraints: '1 <= N <= 1000\n0 <= K <= 100000\n-10^6 <= A[i] <= 10^6',
    sampleInput: '5 2\n1 2 3 4 5\n',
    sampleOutput: '4 5 1 2 3\n',
    notes: 'K can exceed N: use K mod N. K = 0 or K a multiple of N leaves the array unchanged.',
    reference: `import sys
d = sys.stdin.read().split()
n, k = int(d[0]), int(d[1])
a = d[2:2 + n]
k %= n
if k:
    a = a[n - k:] + a[:n - k]
print(' '.join(a))
`,
    tests: [
      S('5 2\n1 2 3 4 5\n', '4 5 1 2 3\n'),
      T([{ type: 'ints', items: [{ var: 'n', min: 3, max: 8 }, { var: 'k', min: 0, max: 'n*2' }] }, ARR('n', -50, 50)], { isPublic: true }),
      T([{ type: 'ints', items: [{ var: 'n', min: 10, max: 40 }, { var: 'k', min: 0, max: 'n*3' }] }, ARR('n', -1000, 1000)]),
      T([{ type: 'ints', items: [{ var: 'n', min: 1, max: 2 }, { var: 'k', min: 0, max: 'n*5' }] }, ARR('n', 0, 9)], { category: 'edge' }),
      T([{ type: 'ints', items: [{ var: 'n', min: 5, max: 10 }, { var: 'k', min: 'n', max: 'n' }] }, ARR('n', 0, 99)], { category: 'edge' }),
      T([{ type: 'ints', items: [{ var: 'n', min: 500, max: 1000 }, { var: 'k', min: 0, max: 100000 }] }, ARR('n', -1000000, 1000000)], { category: 'large' }),
    ],
  },

  // ------------------------------------------------------------------ STRINGS & STRUCTURES (1)
  {
    title: 'Student Records: Topper and Average',
    topic: 'STRINGS',
    difficulty: 'MEDIUM',
    statement:
      'You are given N student records. Each record is a structure with a name (a single word) and marks (an integer). Print the name and marks of the student with the highest marks (if several students tie, print the one who appears FIRST in the input), and then print the class average marks rounded DOWN to an integer.',
    inputFormat: 'First line: integer N.\nNext N lines: a name and an integer mark separated by a space.',
    outputFormat: 'Line 1: "<name> <marks>" of the topper.\nLine 2: floor of the average marks.',
    constraints: '1 <= N <= 200\n1 <= length of name <= 10 (letters only)\n0 <= marks <= 100',
    sampleInput: '3\nAsha 78\nRavi 91\nMeena 91\n',
    sampleOutput: 'Ravi 91\n86\n',
    notes: 'Sum = 260, 260/3 = 86.67 -> 86. Ties keep the earliest record.',
    reference: `import sys
d = sys.stdin.read().split()
n = int(d[0])
recs = [(d[1 + 2 * i], int(d[2 + 2 * i])) for i in range(n)]
best = recs[0]
for r in recs:
    if r[1] > best[1]:
        best = r
print(best[0], best[1])
print(sum(r[1] for r in recs) // n)
`,
    tests: [
      S('3\nAsha 78\nRavi 91\nMeena 91\n', 'Ravi 91\n86\n'),
      T([I('n', 3, 6), { type: 'repeat', count: 'n', fields: [{ type: 'word', minLen: 3, maxLen: 7, capitalize: true }, { type: 'int', min: 0, max: 100 }] }], { isPublic: true }),
      T([I('n', 10, 30), { type: 'repeat', count: 'n', fields: [{ type: 'word', minLen: 3, maxLen: 9, capitalize: true }, { type: 'int', min: 0, max: 100 }] }]),
      T([I('n', 1, 1), { type: 'repeat', count: 'n', fields: [{ type: 'word', minLen: 1, maxLen: 10, capitalize: true }, { type: 'int', min: 0, max: 100 }] }], { category: 'edge' }),
      T([I('n', 5, 12), { type: 'repeat', count: 'n', fields: [{ type: 'word', minLen: 3, maxLen: 6, capitalize: true }, { type: 'int', min: 50, max: 52 }] }], { category: 'edge' }),
      T([I('n', 150, 200), { type: 'repeat', count: 'n', fields: [{ type: 'word', minLen: 3, maxLen: 10, capitalize: true }, { type: 'int', min: 0, max: 100 }] }], { category: 'large' }),
    ],
  },

  // ------------------------------------------------------------------ STACKS (2)
  {
    title: 'Balanced Brackets',
    topic: 'STACKS',
    difficulty: 'MEDIUM',
    statement: 'A string consists only of the characters ( ) [ ] { }. Using a stack, determine whether the brackets are balanced: every opening bracket is closed by the same type of bracket, in the correct order.',
    inputFormat: 'A single line containing the string S.',
    outputFormat: 'Print YES if S is balanced, otherwise NO.',
    constraints: '1 <= |S| <= 100000',
    sampleInput: '{[()]}\n',
    sampleOutput: 'YES\n',
    notes: 'Odd-length strings can never be balanced. Remember to check that the stack is empty at the end.',
    reference: `import sys
s = sys.stdin.read().strip()
pairs = {')': '(', ']': '[', '}': '{'}
st = []
ok = True
for c in s:
    if c in '([{':
        st.append(c)
    else:
        if not st or st.pop() != pairs[c]:
            ok = False
            break
print('YES' if ok and not st else 'NO')
`,
    tests: [
      S('{[()]}\n', 'YES\n'),
      T([{ type: 'brackets', length: { min: 2, max: 10 }, balanced: 0.5 }], { isPublic: true }),
      T([{ type: 'brackets', length: { min: 20, max: 60 }, balanced: 0.5 }]),
      T([{ type: 'brackets', length: { min: 2, max: 2 }, balanced: 0.7 }], { category: 'edge' }),
      T([{ type: 'brackets', length: { min: 100, max: 200 }, balanced: 0.3 }], { category: 'edge' }),
      T([{ type: 'brackets', length: { min: 4000, max: 5000 }, balanced: 0.5 }], { category: 'large' }),
    ],
  },
  {
    title: 'Evaluate a Postfix Expression',
    topic: 'STACKS',
    difficulty: 'MEDIUM',
    statement: 'Evaluate a postfix (reverse Polish) expression using a stack. Operands are single-digit positive integers (1-9) and the operators are +, - and *. For "a b -" the result is a - b.',
    inputFormat: 'First line: integer M, the number of tokens.\nSecond line: M space-separated tokens (operands and operators).',
    outputFormat: 'A single integer: the value of the expression.',
    constraints: '3 <= M <= 17\nThe expression is valid and the result fits in a 32-bit signed integer.',
    sampleInput: '5\n2 3 1 * +\n',
    sampleOutput: '5\n',
    notes: '3 * 1 = 3, then 2 + 3 = 5. Order of operands matters for subtraction: pop the right operand first.',
    reference: `import sys
d = sys.stdin.read().split()
n = int(d[0])
st = []
for t in d[1:1 + n]:
    if t in ('+', '-', '*'):
        b = st.pop()
        a = st.pop()
        st.append(a + b if t == '+' else a - b if t == '-' else a * b)
    else:
        st.append(int(t))
print(st[-1])
`,
    tests: [
      S('5\n2 3 1 * +\n', '5\n'),
      T([{ type: 'postfix', operands: { min: 3, max: 4 }, max: 9 }], { isPublic: true }),
      T([{ type: 'postfix', operands: { min: 5, max: 8 }, max: 9 }]),
      T([{ type: 'postfix', operands: { min: 2, max: 2 }, max: 9 }], { category: 'edge' }),
      T([{ type: 'postfix', operands: { min: 3, max: 6 }, max: 1 }], { category: 'edge' }),
      T([{ type: 'postfix', operands: { min: 8, max: 9 }, max: 9 }], { category: 'large' }),
    ],
  },

  // ------------------------------------------------------------------ QUEUES (1)
  {
    title: 'Circular Queue Simulation',
    topic: 'QUEUES',
    difficulty: 'MEDIUM',
    statement:
      'Simulate a circular queue of fixed capacity C that stores integers. Process Q operations:\n  ENQ x  - insert x at the rear. Print OK, or FULL if the queue is full (the element is not inserted).\n  DEQ    - remove and print the front element, or print EMPTY.\n  FRONT  - print the front element without removing it, or EMPTY.',
    inputFormat: 'First line: C and Q.\nNext Q lines: one operation each.',
    outputFormat: 'One line of output per operation.',
    constraints: '1 <= C <= 10\n1 <= Q <= 100\n1 <= x <= 99',
    sampleInput: '3 5\nENQ 10\nENQ 20\nDEQ\nFRONT\nDEQ\n',
    sampleOutput: 'OK\nOK\n10\n20\n20\n',
    notes: 'Use (rear + 1) % C for wrap-around. Distinguish a full queue from an empty one (track a size counter or leave one slot unused).',
    reference: `import sys
from collections import deque
d = sys.stdin.read().split()
c, q = int(d[0]), int(d[1])
i = 2
dq = deque()
out = []
for _ in range(q):
    op = d[i]; i += 1
    if op == 'ENQ':
        x = int(d[i]); i += 1
        if len(dq) == c:
            out.append('FULL')
        else:
            dq.append(x); out.append('OK')
    elif op == 'DEQ':
        out.append(str(dq.popleft()) if dq else 'EMPTY')
    else:
        out.append(str(dq[0]) if dq else 'EMPTY')
print('\\n'.join(out))
`,
    tests: [
      S('3 5\nENQ 10\nENQ 20\nDEQ\nFRONT\nDEQ\n', 'OK\nOK\n10\n20\n20\n'),
      T([{ type: 'ints', items: [{ var: 'c', min: 2, max: 4 }, { var: 'q', min: 6, max: 12 }] }, OPS('q', [{ name: 'ENQ', args: [{ min: 1, max: 99 }], weight: 4 }, { name: 'DEQ', weight: 2 }, { name: 'FRONT', weight: 1 }])], { isPublic: true }),
      T([{ type: 'ints', items: [{ var: 'c', min: 3, max: 6 }, { var: 'q', min: 15, max: 30 }] }, OPS('q', [{ name: 'ENQ', args: [{ min: 1, max: 99 }], weight: 4 }, { name: 'DEQ', weight: 3 }, { name: 'FRONT', weight: 1 }])]),
      T([{ type: 'ints', items: [{ var: 'c', min: 1, max: 1 }, { var: 'q', min: 5, max: 9 }] }, OPS('q', [{ name: 'ENQ', args: [{ min: 1, max: 99 }], weight: 3 }, { name: 'DEQ', weight: 2 }, { name: 'FRONT', weight: 1 }])], { category: 'edge' }),
      T([{ type: 'ints', items: [{ var: 'c', min: 2, max: 3 }, { var: 'q', min: 20, max: 30 }] }, OPS('q', [{ name: 'ENQ', args: [{ min: 1, max: 99 }], weight: 4 }, { name: 'DEQ', weight: 4 }, { name: 'FRONT', weight: 1 }])], { category: 'edge' }),
      T([{ type: 'ints', items: [{ var: 'c', min: 5, max: 10 }, { var: 'q', min: 60, max: 100 }] }, OPS('q', [{ name: 'ENQ', args: [{ min: 1, max: 99 }], weight: 4 }, { name: 'DEQ', weight: 3 }, { name: 'FRONT', weight: 1 }])], { category: 'large' }),
    ],
  },

  // ------------------------------------------------------------------ LINKED LISTS (2)
  {
    title: 'Remove the N-th Node from the End',
    topic: 'LINKED_LISTS',
    difficulty: 'MEDIUM',
    statement: 'A singly linked list holds N integers. Delete the K-th node counting from the END of the list (K = 1 is the last node) and print the remaining list. If the list becomes empty, print EMPTY.',
    inputFormat: 'First line: N.\nSecond line: N space-separated integers (the list from head to tail).\nThird line: K.',
    outputFormat: 'The remaining elements separated by spaces, or EMPTY.',
    constraints: '1 <= N <= 1000\n1 <= K <= N',
    sampleInput: '5\n1 2 3 4 5\n2\n',
    sampleOutput: '1 2 3 5\n',
    notes: 'K = N removes the head. A two-pointer technique solves it in one pass.',
    reference: `import sys
d = sys.stdin.read().split()
n = int(d[0])
a = d[1:1 + n]
k = int(d[1 + n])
del a[n - k]
print(' '.join(a) if a else 'EMPTY')
`,
    tests: [
      S('5\n1 2 3 4 5\n2\n', '1 2 3 5\n'),
      T([I('n', 3, 7), ARR('n', 1, 99), I('k', 1, 'n')], { isPublic: true }),
      T([I('n', 8, 30), ARR('n', -500, 500), I('k', 1, 'n')]),
      T([I('n', 1, 1), ARR('n', 1, 99), I('k', 1, 'n')], { category: 'edge' }),
      T([I('n', 2, 3), ARR('n', 1, 9), I('k', 'n', 'n')], { category: 'edge' }),
      T([I('n', 500, 1000), ARR('n', -100000, 100000), I('k', 1, 'n')], { category: 'large' }),
    ],
  },
  {
    title: 'Doubly Linked List Operations',
    topic: 'LINKED_LISTS',
    difficulty: 'MEDIUM',
    statement:
      'Maintain a doubly linked list of integers (initially empty) and process Q operations:\n  ADD_FRONT x / ADD_BACK x - insert x at the front / back.\n  DEL_FRONT - delete the first node (do nothing if the list is empty).\n  PRINT_BWD - print the list from tail to head (EMPTY if no nodes).',
    inputFormat: 'First line: Q.\nNext Q lines: one operation each.',
    outputFormat: 'One line for every PRINT_BWD operation.',
    constraints: '1 <= Q <= 100\n1 <= x <= 99',
    sampleInput: '6\nADD_BACK 1\nADD_FRONT 2\nADD_BACK 3\nPRINT_BWD\nDEL_FRONT\nPRINT_BWD\n',
    sampleOutput: '3 1 2\n3 1\n',
    notes: 'The input always contains at least one PRINT_BWD operation. Deleting from an empty list must not crash.',
    reference: `import sys
from collections import deque
d = sys.stdin.read().split()
q = int(d[0])
i = 1
dq = deque()
out = []
for _ in range(q):
    op = d[i]; i += 1
    if op in ('ADD_FRONT', 'ADD_BACK'):
        x = int(d[i]); i += 1
        if op == 'ADD_FRONT':
            dq.appendleft(x)
        else:
            dq.append(x)
    elif op == 'DEL_FRONT':
        if dq: dq.popleft()
    else:
        out.append(' '.join(map(str, reversed(dq))) if dq else 'EMPTY')
print('\\n'.join(out))
`,
    tests: [
      S('6\nADD_BACK 1\nADD_FRONT 2\nADD_BACK 3\nPRINT_BWD\nDEL_FRONT\nPRINT_BWD\n', '3 1 2\n3 1\n'),
      T([I('q', 6, 10), OPS('q', [{ name: 'ADD_FRONT', args: [{ min: 1, max: 99 }], weight: 3 }, { name: 'ADD_BACK', args: [{ min: 1, max: 99 }], weight: 3 }, { name: 'DEL_FRONT', weight: 2 }, { name: 'PRINT_BWD', weight: 2 }], { ensureLast: 'PRINT_BWD' })], { isPublic: true }),
      T([I('q', 15, 30), OPS('q', [{ name: 'ADD_FRONT', args: [{ min: 1, max: 99 }], weight: 3 }, { name: 'ADD_BACK', args: [{ min: 1, max: 99 }], weight: 3 }, { name: 'DEL_FRONT', weight: 2 }, { name: 'PRINT_BWD', weight: 2 }], { ensureLast: 'PRINT_BWD' })]),
      T([I('q', 3, 4), OPS('q', [{ name: 'ADD_FRONT', args: [{ min: 1, max: 99 }], weight: 2 }, { name: 'DEL_FRONT', weight: 3 }, { name: 'PRINT_BWD', weight: 2 }], { ensureLast: 'PRINT_BWD' })], { category: 'edge' }),
      T([I('q', 10, 14), OPS('q', [{ name: 'ADD_BACK', args: [{ min: 1, max: 99 }], weight: 2 }, { name: 'DEL_FRONT', weight: 4 }, { name: 'PRINT_BWD', weight: 2 }], { ensureLast: 'PRINT_BWD' })], { category: 'edge' }),
      T([I('q', 60, 100), OPS('q', [{ name: 'ADD_FRONT', args: [{ min: 1, max: 99 }], weight: 4 }, { name: 'ADD_BACK', args: [{ min: 1, max: 99 }], weight: 4 }, { name: 'DEL_FRONT', weight: 2 }, { name: 'PRINT_BWD', weight: 1 }], { ensureLast: 'PRINT_BWD' })], { category: 'large' }),
    ],
  },

  // ------------------------------------------------------------------ BINARY TREES (2)
  {
    title: 'Binary Tree Traversals',
    topic: 'BINARY_TREES',
    difficulty: 'MEDIUM',
    statement:
      'A binary tree is given in LEVEL-ORDER form: tokens are read left to right, and -1 means "no node". The root is the first token; each existing node, in order, consumes the next two tokens as its left and right child (trailing -1 tokens may be omitted). Print the INORDER and PREORDER traversals.',
    inputFormat: 'First line: integer M, the number of tokens.\nSecond line: M space-separated integers (node values are >= 0; -1 means no node).',
    outputFormat: 'Two lines: inorder and preorder traversals (values separated by spaces).',
    constraints: '1 <= M <= 200\n0 <= node value <= 99',
    sampleInput: '7\n1 2 3 4 5 -1 -1\n',
    sampleOutput: '4 2 5 1 3\n1 2 4 5 3\n',
    notes: 'Tree: 1 has children 2 and 3; 2 has children 4 and 5; node 3 has no children (its two child tokens are -1).',
    reference: `import sys
from collections import deque
sys.setrecursionlimit(10000)
d = sys.stdin.read().split()
m = int(d[0])
t = list(map(int, d[1:1 + m]))
L, R, V = {}, {}, [t[0]]
q = deque([0])
i = 1
while q and i < m:
    u = q.popleft()
    for side in (L, R):
        if i < m:
            if t[i] != -1:
                V.append(t[i]); side[u] = len(V) - 1; q.append(len(V) - 1)
            i += 1
def ino(u):
    return [] if u is None else ino(L.get(u)) + [V[u]] + ino(R.get(u))
def pre(u):
    return [] if u is None else [V[u]] + pre(L.get(u)) + pre(R.get(u))
for f in (ino, pre):
    print(' '.join(map(str, f(0))))
`,
    tests: [
      S('7\n1 2 3 4 5 -1 -1\n', '4 2 5 1 3\n1 2 4 5 3\n'),
      T([{ type: 'binaryTree', nodes: { min: 4, max: 7 }, min: 0, max: 99 }], { isPublic: true }),
      T([{ type: 'binaryTree', nodes: { min: 8, max: 15 }, min: 0, max: 99 }]),
      T([{ type: 'binaryTree', nodes: { min: 1, max: 1 }, min: 0, max: 99 }], { category: 'edge' }),
      T([{ type: 'binaryTree', nodes: { min: 2, max: 3 }, min: 0, max: 9 }], { category: 'edge' }),
      T([{ type: 'binaryTree', nodes: { min: 40, max: 80 }, min: 0, max: 99 }], { category: 'large' }),
    ],
  },
  {
    title: 'Height and Leaf Count of a Binary Tree',
    topic: 'BINARY_TREES',
    difficulty: 'MEDIUM',
    statement:
      'The tree is given in the same LEVEL-ORDER form as in the traversal problem (-1 means "no node"). Print the HEIGHT of the tree (number of NODES on the longest root-to-leaf path).',
    inputFormat: 'First line: integer M, the number of tokens.\nSecond line: M space-separated integers (values >= 0; -1 means no node).',
    outputFormat: 'A single integer: the height of the tree.',
    constraints: '1 <= M <= 200\n0 <= node value <= 99',
    sampleInput: '7\n1 2 3 4 5 -1 -1\n',
    sampleOutput: '3\n',
    notes: 'A single node has height 1. In the sample, the longest path 1 -> 2 -> 4 has 3 nodes.',
    reference: `import sys
from collections import deque
sys.setrecursionlimit(10000)
d = sys.stdin.read().split()
m = int(d[0])
t = list(map(int, d[1:1 + m]))
L, R, V = {}, {}, [t[0]]
q = deque([0])
i = 1
while q and i < m:
    u = q.popleft()
    for side in (L, R):
        if i < m:
            if t[i] != -1:
                V.append(t[i]); side[u] = len(V) - 1; q.append(len(V) - 1)
            i += 1
def h(u):
    return 0 if u is None else 1 + max(h(L.get(u)), h(R.get(u)))
print(h(0))
`,
    tests: [
      S('7\n1 2 3 4 5 -1 -1\n', '3\n'),
      T([{ type: 'binaryTree', nodes: { min: 4, max: 8 }, min: 0, max: 99 }], { isPublic: true }),
      T([{ type: 'binaryTree', nodes: { min: 9, max: 20 }, min: 0, max: 99 }]),
      T([{ type: 'binaryTree', nodes: { min: 1, max: 1 }, min: 0, max: 99 }], { category: 'edge' }),
      T([{ type: 'binaryTree', nodes: { min: 2, max: 4 }, min: 0, max: 9 }], { category: 'edge' }),
      T([{ type: 'binaryTree', nodes: { min: 50, max: 90 }, min: 0, max: 99 }], { category: 'large' }),
    ],
  },

  // ------------------------------------------------------------------ BST (1)
  {
    title: 'BST Height, Search and Inorder',
    topic: 'BST',
    difficulty: 'MEDIUM',
    statement:
      'Insert N DISTINCT integers, in the given order, into an initially empty Binary Search Tree (smaller keys go left, larger keys go right). Then print: (1) FOUND or NOT FOUND depending on whether the key K exists in the tree, (2) the inorder traversal.',
    inputFormat: 'First line: N.\nSecond line: N distinct integers.\nThird line: K.',
    outputFormat: 'Line 1: FOUND or NOT FOUND.\nLine 2: inorder traversal (space separated).',
    constraints: '1 <= N <= 300\n1 <= key <= 1000',
    sampleInput: '5\n50 30 70 20 40\n40\n',
    sampleOutput: 'FOUND\n20 30 40 50 70\n',
    notes: 'Inorder traversal of a BST visits keys in ascending order.',
    reference: `import sys
d = sys.stdin.read().split()
n = int(d[0])
a = list(map(int, d[1:1 + n]))
k = int(d[1 + n])
print('FOUND' if k in set(a) else 'NOT FOUND')
print(' '.join(map(str, sorted(a))))
`,
    tests: [
      S('5\n50 30 70 20 40\n40\n', 'FOUND\n20 30 40 50 70\n'),
      T([I('n', 4, 8), ARR('n', 1, 99, { unique: true, var: 'arr' }), { type: 'pick', from: 'arr', prob: 0.6, min: 1, max: 99 }], { isPublic: true }),
      T([I('n', 15, 40), ARR('n', 1, 200, { unique: true, var: 'arr' }), { type: 'pick', from: 'arr', prob: 0.5, min: 1, max: 200 }]),
      T([I('n', 1, 1), ARR('n', 1, 99, { unique: true, var: 'arr' }), { type: 'pick', from: 'arr', prob: 0.5, min: 1, max: 99 }], { category: 'edge' }),
      T([I('n', 5, 10), ARR('n', 1, 99, { unique: true, sorted: 'asc', var: 'arr' }), { type: 'pick', from: 'arr', prob: 0.5, min: 1, max: 99 }], { category: 'edge' }),
      T([I('n', 200, 300), ARR('n', 1, 1000, { unique: true, var: 'arr' }), { type: 'pick', from: 'arr', prob: 0.5, min: 1, max: 1000 }], { category: 'large' }),
    ],
  },

  // ------------------------------------------------------------------ GRAPHS (2)
  {
    title: 'BFS Traversal Order',
    topic: 'GRAPHS',
    difficulty: 'MEDIUM',
    statement:
      'An undirected, unweighted graph has N vertices (numbered 1..N) and M edges. Starting from vertex S, perform a Breadth First Search, always visiting the neighbours of a vertex in INCREASING order of vertex number. Print the vertices in the order they are visited. Only vertices reachable from S are printed.',
    inputFormat: 'First line: N and M.\nNext M lines: two integers u v (an edge).\nLast line: S.',
    outputFormat: 'The BFS visiting order, separated by spaces.',
    constraints: '1 <= N <= 100\n0 <= M <= N(N-1)/2\nNo self loops or duplicate edges.',
    sampleInput: '5 4\n1 2\n1 3\n2 4\n3 5\n1\n',
    sampleOutput: '1 2 3 4 5\n',
    notes: 'Use a queue and a visited array. If the graph is disconnected only the component of S is printed.',
    reference: `import sys
from collections import deque
d = sys.stdin.read().split()
n, m = int(d[0]), int(d[1])
adj = [[] for _ in range(n + 1)]
p = 2
for _ in range(m):
    u, v = int(d[p]), int(d[p + 1]); p += 2
    adj[u].append(v); adj[v].append(u)
s = int(d[p])
seen = [False] * (n + 1)
seen[s] = True
q = deque([s])
order = []
while q:
    u = q.popleft(); order.append(u)
    for v in sorted(adj[u]):
        if not seen[v]:
            seen[v] = True; q.append(v)
print(' '.join(map(str, order)))
`,
    tests: [
      S('5 4\n1 2\n1 3\n2 4\n3 5\n1\n', '1 2 3 4 5\n'),
      T([{ type: 'graph', nodes: { min: 3, max: 6 }, connected: true, extraEdges: { min: 0, max: 3 } }, I('s', 1, 'n')], { isPublic: true }),
      T([{ type: 'graph', nodes: { min: 6, max: 12 }, connected: true, extraEdges: { min: 2, max: 8 } }, I('s', 1, 'n')]),
      T([{ type: 'graph', nodes: { min: 1, max: 1 }, connected: true }, I('s', 1, 'n')], { category: 'edge' }),
      T([{ type: 'graph', nodes: { min: 5, max: 8 }, connected: false, edges: { min: 0, max: 3 } }, I('s', 1, 'n')], { category: 'edge' }),
      T([{ type: 'graph', nodes: { min: 50, max: 100 }, connected: true, extraEdges: { min: 20, max: 80 } }, I('s', 1, 'n')], { category: 'large' }),
    ],
  },
  {
    title: 'Connected Components (DFS)',
    topic: 'GRAPHS',
    difficulty: 'MEDIUM',
    statement: 'Given an undirected graph with N vertices (numbered 1..N) and M edges, use Depth First Search to find the number of connected components.',
    inputFormat: 'First line: N and M.\nNext M lines: two integers u v (an edge).',
    outputFormat: 'A single integer: the number of connected components.',
    constraints: '1 <= N <= 150\n0 <= M <= N(N-1)/2\nNo self loops or duplicate edges.',
    sampleInput: '6 4\n1 2\n2 3\n4 5\n3 1\n',
    sampleOutput: '3\n',
    notes: 'Components: {1,2,3}, {4,5}, {6}. Isolated vertices count as components.',
    reference: `import sys
sys.setrecursionlimit(10000)
d = sys.stdin.read().split()
n, m = int(d[0]), int(d[1])
adj = [[] for _ in range(n + 1)]
p = 2
for _ in range(m):
    u, v = int(d[p]), int(d[p + 1]); p += 2
    adj[u].append(v); adj[v].append(u)
seen = [False] * (n + 1)
comp = 0
for s in range(1, n + 1):
    if not seen[s]:
        comp += 1
        stack = [s]; seen[s] = True
        while stack:
            u = stack.pop()
            for v in adj[u]:
                if not seen[v]:
                    seen[v] = True; stack.append(v)
print(comp)
`,
    tests: [
      S('6 4\n1 2\n2 3\n4 5\n3 1\n', '3\n'),
      T([{ type: 'graph', nodes: { min: 4, max: 8 }, connected: false, edges: { min: 2, max: 6 } }], { isPublic: true }),
      T([{ type: 'graph', nodes: { min: 10, max: 20 }, connected: false, edges: { min: 5, max: 20 } }]),
      T([{ type: 'graph', nodes: { min: 1, max: 1 }, connected: false, edges: { min: 0, max: 0 } }], { category: 'edge' }),
      T([{ type: 'graph', nodes: { min: 5, max: 8 }, connected: false, edges: { min: 0, max: 0 } }], { category: 'edge' }),
      T([{ type: 'graph', nodes: { min: 80, max: 150 }, connected: false, edges: { min: 30, max: 120 } }], { category: 'large' }),
    ],
  },

  // ------------------------------------------------------------------ HASHING (1)
  {
    title: 'Count Pairs with a Given Sum',
    topic: 'HASHING',
    difficulty: 'MEDIUM',
    statement: 'Given an array A of N integers and a target T, count the number of index pairs (i, j) with i < j such that A[i] + A[j] = T. Use hashing to do this in O(N) expected time.',
    inputFormat: 'First line: N and T.\nSecond line: N space-separated integers.',
    outputFormat: 'A single integer: the number of pairs.',
    constraints: '2 <= N <= 1000\n-100 <= A[i] <= 100\n-200 <= T <= 200',
    sampleInput: '5 6\n1 5 7 -1 5\n',
    sampleOutput: '3\n',
    notes: 'Pairs by index: (1,5) twice because 5 appears twice, and (7,-1). Remember to count duplicates correctly: add the frequency of T - x BEFORE inserting x.',
    reference: `import sys
from collections import Counter
d = sys.stdin.read().split()
n, t = int(d[0]), int(d[1])
a = list(map(int, d[2:2 + n]))
c = Counter()
res = 0
for x in a:
    res += c[t - x]
    c[x] += 1
print(res)
`,
    tests: [
      S('5 6\n1 5 7 -1 5\n', '3\n'),
      T([{ type: 'ints', items: [{ var: 'n', min: 4, max: 8 }, { var: 't', min: -10, max: 10 }] }, ARR('n', -10, 10)], { isPublic: true }),
      T([{ type: 'ints', items: [{ var: 'n', min: 15, max: 40 }, { var: 't', min: -10, max: 10 }] }, ARR('n', -10, 10)]),
      T([{ type: 'ints', items: [{ var: 'n', min: 2, max: 2 }, { var: 't', min: -5, max: 5 }] }, ARR('n', -3, 3)], { category: 'edge' }),
      T([{ type: 'ints', items: [{ var: 'n', min: 6, max: 12 }, { var: 't', min: 0, max: 2 }] }, ARR('n', -1, 1)], { category: 'edge' }),
      T([{ type: 'ints', items: [{ var: 'n', min: 800, max: 1000 }, { var: 't', min: -20, max: 20 }] }, ARR('n', -50, 50)], { category: 'large' }),
    ],
  },

  // ------------------------------------------------------------------ PRIORITY QUEUES (1)
  {
    title: 'Min Priority Queue Operations',
    topic: 'PRIORITY_QUEUES',
    difficulty: 'MEDIUM',
    statement:
      'Implement a MIN priority queue (a binary min-heap) that stores integers. Process Q operations:\n  INSERT x - insert x (nothing is printed).\n  EXTRACT  - remove and print the smallest element, or print EMPTY.\n  PEEK     - print the smallest element without removing it, or EMPTY.',
    inputFormat: 'First line: Q.\nNext Q lines: one operation each.',
    outputFormat: 'One line for every EXTRACT and PEEK operation.',
    constraints: '1 <= Q <= 100\n1 <= x <= 99\nDuplicate values are allowed.',
    sampleInput: '6\nINSERT 5\nINSERT 2\nINSERT 8\nEXTRACT\nPEEK\nEXTRACT\n',
    sampleOutput: '2\n5\n5\n',
    notes: 'The input always contains at least one EXTRACT.',
    reference: `import sys, heapq
d = sys.stdin.read().split()
q = int(d[0])
i = 1
h = []
out = []
for _ in range(q):
    op = d[i]; i += 1
    if op == 'INSERT':
        heapq.heappush(h, int(d[i])); i += 1
    elif op == 'EXTRACT':
        out.append(str(heapq.heappop(h)) if h else 'EMPTY')
    else:
        out.append(str(h[0]) if h else 'EMPTY')
print('\\n'.join(out))
`,
    tests: [
      S('6\nINSERT 5\nINSERT 2\nINSERT 8\nEXTRACT\nPEEK\nEXTRACT\n', '2\n5\n5\n'),
      T([I('q', 6, 10), OPS('q', [{ name: 'INSERT', args: [{ min: 1, max: 99 }], weight: 4 }, { name: 'EXTRACT', weight: 2 }, { name: 'PEEK', weight: 1 }], { ensureLast: 'EXTRACT' })], { isPublic: true }),
      T([I('q', 15, 30), OPS('q', [{ name: 'INSERT', args: [{ min: 1, max: 99 }], weight: 4 }, { name: 'EXTRACT', weight: 3 }, { name: 'PEEK', weight: 1 }], { ensureLast: 'EXTRACT' })]),
      T([I('q', 1, 2), OPS('q', [{ name: 'INSERT', args: [{ min: 1, max: 99 }], weight: 1 }, { name: 'EXTRACT', weight: 2 }], { ensureLast: 'EXTRACT' })], { category: 'edge' }),
      T([I('q', 10, 14), OPS('q', [{ name: 'INSERT', args: [{ min: 1, max: 5 }], weight: 3 }, { name: 'EXTRACT', weight: 4 }, { name: 'PEEK', weight: 1 }], { ensureLast: 'EXTRACT' })], { category: 'edge' }),
      T([I('q', 60, 100), OPS('q', [{ name: 'INSERT', args: [{ min: 1, max: 99 }], weight: 5 }, { name: 'EXTRACT', weight: 3 }, { name: 'PEEK', weight: 1 }], { ensureLast: 'EXTRACT' })], { category: 'large' }),
    ],
  },
];

module.exports = questions;
