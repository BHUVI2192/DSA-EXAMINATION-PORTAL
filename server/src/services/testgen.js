/**
 * Parameterised test-input generator.
 *
 * A TEMPLATE test case stores JSON like:
 *   { "lines": [
 *       { "type": "int",      "var": "n", "min": 3, "max": 10 },
 *       { "type": "intArray", "length": "n", "min": -50, "max": 50, "unique": false }
 *   ] }
 *
 * Every generator is driven by a seeded PRNG, so (template, seed) always yields the same input.
 * Inputs are valid by construction (ranges are checked, graphs have no duplicate edges, bracket
 * strings have even length, etc.). Expected outputs are produced by running the question's
 * reference solution in Judge0 (see grading.js), so they are always consistent with the input.
 *
 * Numeric parameters may be numbers or tiny expressions: "n", "n+1", "n-1", "n*3", "n/2", "arr.length".
 */
const { makeRng } = require('../utils/prng');

class TemplateError extends Error {}

const ATOM = '[A-Za-z_][\\w]*(?:\\.length)?|\\d+';
const EXPR_RE = new RegExp(`^(${ATOM})(?:\\s*([+\\-*/])\\s*(${ATOM}))?$`);

function atom(tok, vars) {
  if (/^\d+$/.test(tok)) return parseInt(tok, 10);
  if (tok.endsWith('.length')) {
    const v = vars[tok.slice(0, -7)];
    if (!Array.isArray(v)) throw new TemplateError(`"${tok}" refers to an unknown array variable`);
    return v.length;
  }
  const v = vars[tok];
  if (typeof v !== 'number') throw new TemplateError(`Unknown numeric variable "${tok}" (define it earlier with "var")`);
  return v;
}

function num(x, vars, what = 'value') {
  if (typeof x === 'number' && Number.isFinite(x)) return Math.trunc(x);
  if (typeof x === 'string') {
    const m = x.trim().match(EXPR_RE);
    if (m) {
      const a = atom(m[1], vars);
      if (!m[2]) return a;
      const b = atom(m[3], vars);
      switch (m[2]) {
        case '+': return a + b;
        case '-': return a - b;
        case '*': return a * b;
        case '/': return b === 0 ? 0 : Math.floor(a / b);
      }
    }
  }
  throw new TemplateError(`Invalid numeric expression for ${what}: ${JSON.stringify(x)}`);
}

function span(spec, vars, what) {
  if (!spec || spec.min === undefined || spec.max === undefined) {
    throw new TemplateError(`${what}: "min" and "max" are required`);
  }
  const lo = num(spec.min, vars, `${what}.min`);
  const hi = num(spec.max, vars, `${what}.max`);
  if (lo > hi) throw new TemplateError(`${what}: min (${lo}) is greater than max (${hi})`);
  return [lo, hi];
}

function sampleUnique(rng, lo, hi, count) {
  const range = hi - lo + 1;
  if (count > range) throw new TemplateError(`Cannot draw ${count} unique values from [${lo}, ${hi}]`);
  if (range <= 5000 || range <= count * 4) {
    const all = [];
    for (let v = lo; v <= hi; v++) all.push(v);
    return rng.shuffle(all).slice(0, count);
  }
  const set = new Set();
  while (set.size < count) set.add(rng.int(lo, hi));
  return [...set];
}

const WORD_ALPHABET = 'abcdefghijklmnopqrstuvwxyz';

function makeWord(rng, spec, vars) {
  const [lo, hi] = span({ min: spec.minLen ?? spec.min ?? 3, max: spec.maxLen ?? spec.max ?? 8 }, vars, 'word length');
  const alphabet = spec.alphabet || WORD_ALPHABET;
  let w = '';
  const len = rng.int(Math.max(1, lo), Math.max(1, hi));
  for (let i = 0; i < len; i++) w += alphabet[rng.int(0, alphabet.length - 1)];
  return spec.capitalize ? w[0].toUpperCase() + w.slice(1) : w;
}

function balancedBrackets(rng, len, kinds) {
  const pairs = [];
  for (let i = 0; i + 1 < kinds.length; i += 2) pairs.push([kinds[i], kinds[i + 1]]);
  const stack = [];
  let out = '';
  for (let i = 0; i < len; i++) {
    const remaining = len - i;
    const canOpen = stack.length + 1 <= remaining - 1;
    const canClose = stack.length > 0;
    if (canClose && (!canOpen || rng.chance(0.45))) {
      out += stack.pop();
    } else {
      const p = rng.pick(pairs);
      out += p[0];
      stack.push(p[1]);
    }
  }
  return out;
}

const GENERATORS = {
  literal(spec, ctx, out) {
    out.push(String(spec.text ?? ''));
  },

  int(spec, ctx, out) {
    const [lo, hi] = span(spec, ctx.vars, 'int');
    const v = ctx.rng.int(lo, hi);
    if (spec.var) ctx.vars[spec.var] = v;
    if (spec.emit !== false) out.push(String(v));
  },

  ints(spec, ctx, out) {
    if (!Array.isArray(spec.items) || !spec.items.length) throw new TemplateError('ints: "items" array required');
    const parts = [];
    for (const it of spec.items) {
      const [lo, hi] = span(it, ctx.vars, 'ints item');
      const v = ctx.rng.int(lo, hi);
      if (it.var) ctx.vars[it.var] = v;
      parts.push(v);
    }
    out.push(parts.join(' '));
  },

  intArray(spec, ctx, out) {
    const len = num(spec.length, ctx.vars, 'intArray.length');
    if (len < 0 || len > 200000) throw new TemplateError('intArray.length out of range');
    const [lo, hi] = span(spec, ctx.vars, 'intArray');
    let arr;
    if (spec.unique) arr = sampleUnique(ctx.rng, lo, hi, len);
    else {
      arr = [];
      for (let i = 0; i < len; i++) arr.push(ctx.rng.int(lo, hi));
    }
    if (spec.sorted === 'asc' || spec.sorted === true) arr.sort((a, b) => a - b);
    if (spec.sorted === 'desc') arr.sort((a, b) => b - a);
    if (spec.var) ctx.vars[spec.var] = arr;
    if (spec.emit !== false) out.push(arr.join(' '));
  },

  string(spec, ctx, out) {
    const len =
      spec.length && typeof spec.length === 'object' && spec.length.min !== undefined
        ? ctx.rng.int(...span(spec.length, ctx.vars, 'string.length'))
        : num(spec.length, ctx.vars, 'string.length');
    const alphabet = spec.alphabet || WORD_ALPHABET;
    let s = '';
    for (let i = 0; i < len; i++) s += alphabet[ctx.rng.int(0, alphabet.length - 1)];
    out.push(s);
  },

  repeat(spec, ctx, out) {
    const count = num(spec.count, ctx.vars, 'repeat.count');
    if (!Array.isArray(spec.fields) || !spec.fields.length) throw new TemplateError('repeat: "fields" required');
    for (let i = 0; i < count; i++) {
      const toks = spec.fields.map((f) => {
        if (f.type === 'word') return makeWord(ctx.rng, f, ctx.vars);
        if (f.type === 'int') return ctx.rng.int(...span(f, ctx.vars, 'repeat int field'));
        throw new TemplateError(`repeat: unsupported field type "${f.type}"`);
      });
      out.push(toks.join(' '));
    }
  },

  brackets(spec, ctx, out) {
    const [lo, hi] = span(spec.length, ctx.vars, 'brackets.length');
    let len = ctx.rng.int(Math.max(2, lo), Math.max(2, hi));
    if (len % 2) len = len + 1 <= Math.max(hi, 2) ? len + 1 : len - 1;
    if (len < 2) len = 2;
    const kinds = spec.kinds || '()[]{}';
    let s = balancedBrackets(ctx.rng, len, kinds);
    if (!ctx.rng.chance(spec.balanced ?? 0.5)) {
      // corrupt: swap one char for a random bracket char, or truncate-and-append an extra opener
      const arr = s.split('');
      const i = ctx.rng.int(0, arr.length - 1);
      arr[i] = ctx.rng.pick(kinds.split(''));
      s = arr.join('');
    }
    out.push(s);
  },

  postfix(spec, ctx, out) {
    const [lo, hi] = span(spec.operands, ctx.vars, 'postfix.operands');
    const k = ctx.rng.int(Math.max(2, lo), Math.max(2, hi));
    const maxVal = spec.max ?? 9;
    const opChars = (spec.ops || '+-*').split('');
    const tokens = [];
    let pushed = 0;
    let depth = 0;
    while (pushed < k || depth > 1) {
      const canPush = pushed < k;
      const canOp = depth >= 2;
      if (canPush && (!canOp || ctx.rng.chance(0.55))) {
        tokens.push(String(ctx.rng.int(1, maxVal)));
        pushed++;
        depth++;
      } else {
        tokens.push(ctx.rng.pick(opChars));
        depth--;
      }
    }
    out.push(String(tokens.length));
    out.push(tokens.join(' '));
  },

  ops(spec, ctx, out) {
    const count = num(spec.count, ctx.vars, 'ops.count');
    if (!Array.isArray(spec.ops) || !spec.ops.length) throw new TemplateError('ops: "ops" array required');
    const total = spec.ops.reduce((s, o) => s + (o.weight ?? 1), 0);
    const lines = [];
    for (let i = 0; i < count; i++) {
      let r = ctx.rng.next() * total;
      let def = spec.ops[spec.ops.length - 1];
      for (const o of spec.ops) {
        r -= o.weight ?? 1;
        if (r < 0) {
          def = o;
          break;
        }
      }
      const args = (def.args || []).map((a) => ctx.rng.int(...span(a, ctx.vars, `ops.${def.name}.arg`)));
      lines.push([def.name, ...args].join(' '));
    }
    if (spec.ensureLast && lines.length) lines[lines.length - 1] = spec.ensureLast;
    out.push(...lines);
  },

  binaryTree(spec, ctx, out) {
    const [nlo, nhi] = span(spec.nodes, ctx.vars, 'binaryTree.nodes');
    const n = ctx.rng.int(Math.max(1, nlo), Math.max(1, nhi));
    const vmin = spec.min ?? 0;
    const vmax = spec.max ?? 99;
    if (vmin < 0) throw new TemplateError('binaryTree: values must be >= 0 because -1 marks a missing child');
    const values = spec.unique ? sampleUnique(ctx.rng, vmin, vmax, n) : Array.from({ length: n }, () => ctx.rng.int(vmin, vmax));
    const nodes = [{ v: values[0], l: null, r: null }];
    const slots = [[0, 'l'], [0, 'r']];
    while (nodes.length < n) {
      const [p, side] = slots.splice(ctx.rng.int(0, slots.length - 1), 1)[0];
      const id = nodes.length;
      nodes.push({ v: values[id], l: null, r: null });
      nodes[p][side] = id;
      slots.push([id, 'l'], [id, 'r']);
    }
    const tokens = [];
    const q = [0];
    for (let qi = 0; qi < q.length; qi++) {
      const id = q[qi];
      if (id === null) {
        tokens.push(-1);
        continue;
      }
      tokens.push(nodes[id].v);
      q.push(nodes[id].l, nodes[id].r);
    }
    while (tokens.length && tokens[tokens.length - 1] === -1) tokens.pop();
    ctx.vars[spec.var || 'treeNodes'] = n;
    out.push(String(tokens.length));
    out.push(tokens.join(' '));
  },

  graph(spec, ctx, out) {
    const nVar = spec.nVar || 'n';
    const mVar = spec.mVar || 'm';
    const [nlo, nhi] = span(spec.nodes, ctx.vars, 'graph.nodes');
    const n = ctx.rng.int(Math.max(1, nlo), Math.max(1, nhi));
    const directed = !!spec.directed;
    const maxEdges = directed ? n * (n - 1) : (n * (n - 1)) / 2;
    const seen = new Set();
    const edges = [];
    const key = (u, v) => (directed ? `${u},${v}` : `${Math.min(u, v)},${Math.max(u, v)}`);
    const add = (u, v) => {
      if (u === v) return false;
      const k = key(u, v);
      if (seen.has(k)) return false;
      seen.add(k);
      edges.push(directed || ctx.rng.chance(0.5) ? [u, v] : [v, u]);
      return true;
    };
    let want;
    if (spec.connected) {
      const perm = ctx.rng.shuffle(Array.from({ length: n }, (_, i) => i + 1));
      for (let i = 1; i < n; i++) add(perm[i], perm[ctx.rng.int(0, i - 1)]);
      const [elo, ehi] = span(spec.extraEdges || { min: 0, max: 0 }, ctx.vars, 'graph.extraEdges');
      want = edges.length + ctx.rng.int(elo, ehi);
    } else {
      const [elo, ehi] = span(spec.edges || { min: 0, max: n }, ctx.vars, 'graph.edges');
      want = ctx.rng.int(elo, ehi);
    }
    want = Math.min(want, maxEdges);
    let tries = 0;
    while (edges.length < want && tries < want * 30 + 200) {
      tries++;
      add(ctx.rng.int(1, n), ctx.rng.int(1, n));
    }
    const shuffled = ctx.rng.shuffle(edges);
    ctx.vars[nVar] = n;
    ctx.vars[mVar] = shuffled.length;
    out.push(`${n} ${shuffled.length}`);
    for (const [u, v] of shuffled) out.push(`${u} ${v}`);
  },

  pick(spec, ctx, out) {
    const arr = ctx.vars[spec.from];
    if (!Array.isArray(arr) || !arr.length) throw new TemplateError(`pick: "${spec.from}" is not a non-empty array variable`);
    const [lo, hi] = span(spec, ctx.vars, 'pick');
    const v = ctx.rng.chance(spec.prob ?? 0.5) ? ctx.rng.pick(arr) : ctx.rng.int(lo, hi);
    if (spec.var) ctx.vars[spec.var] = v;
    out.push(String(v));
  },
};

function generate(template, seed) {
  if (!template || !Array.isArray(template.lines)) throw new TemplateError('Template must be an object with a "lines" array');
  const ctx = { rng: makeRng(seed), vars: {} };
  const out = [];
  for (const spec of template.lines) {
    const gen = GENERATORS[spec && spec.type];
    if (!gen) throw new TemplateError(`Unknown generator type "${spec && spec.type}"`);
    gen(spec, ctx, out);
  }
  return out.join('\n') + '\n';
}

/** Throws TemplateError if the template cannot produce valid input for several seeds. */
function validateTemplate(template) {
  for (const seed of ['validate-1', 'validate-2', 'validate-3', 'validate-4', 'validate-5']) {
    const input = generate(template, seed);
    if (!input.trim()) throw new TemplateError('Template generated empty input');
  }
  return true;
}

/**
 * Build one student's persisted test set from a question's test cases.
 * - STATIC cases are copied; cases sharing a variantGroup are collapsed to one chosen per student.
 * - TEMPLATE cases are generated from (template, `${seed}:${testCaseId}`).
 */
function buildStudentTests(testCases, seed) {
  const rng = makeRng(`${seed}:variants`);
  const sorted = testCases.slice().sort((a, b) => a.position - b.position);
  const chosen = [];
  const groups = new Map();
  for (const tc of sorted) {
    if (tc.variantGroup) {
      if (!groups.has(tc.variantGroup)) groups.set(tc.variantGroup, []);
      groups.get(tc.variantGroup).push(tc);
    } else chosen.push(tc);
  }
  for (const arr of groups.values()) chosen.push(arr[rng.int(0, arr.length - 1)]);
  chosen.sort((a, b) => a.position - b.position);
  return chosen.map((tc, i) => {
    const tseed = `${seed}:${tc.id}`;
    const input = tc.kind === 'TEMPLATE' ? generate(tc.template, tseed) : tc.input || '';
    return {
      testCaseId: tc.id,
      isPublic: tc.isPublic,
      category: tc.category,
      weight: tc.weight,
      position: i,
      seed: tseed,
      input,
      expectedOutput: tc.kind === 'STATIC' && tc.expectedOutput != null && tc.expectedOutput !== '' ? tc.expectedOutput : null,
    };
  });
}

module.exports = { generate, validateTemplate, buildStudentTests, TemplateError };
