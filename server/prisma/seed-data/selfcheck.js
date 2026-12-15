/**
 * Offline sanity check of the bundled question bank (no database, no Judge0 needed).
 * Runs each bundled reference solution with your LOCAL python3 against (a) its sample and
 * (b) generated inputs for several seeds. This only executes code shipped in this repository.
 *   npm run check:seed
 */
const { spawnSync } = require('child_process');
const questions = require('./questions');
const { generate } = require('../../src/services/testgen');
const { outputsMatch } = require('../../src/utils/compare');
const { TOPIC_QUESTION_COUNTS } = require('../../src/utils/constants');

const py = (code, input) => spawnSync('python3', ['-I', '-c', code], { input, encoding: 'utf8', timeout: 10000 });

let failures = 0;
const counts = {};
for (const q of questions) {
  counts[q.topic] = (counts[q.topic] || 0) + 1;
  const sample = py(q.reference, q.sampleInput);
  if (sample.status !== 0 || !outputsMatch(sample.stdout, q.sampleOutput)) {
    failures++;
    console.log(`FAIL sample  ${q.title}\n  expected: ${JSON.stringify(q.sampleOutput)}\n  got:      ${JSON.stringify(sample.stdout)} ${sample.stderr}`);
    continue;
  }
  let ran = 0;
  for (const t of q.tests) {
    const seeds = t.kind === 'TEMPLATE' ? ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'] : ['-'];
    for (const s of seeds) {
      const input = t.kind === 'TEMPLATE' ? generate(t.template, `${s}:${q.title}`) : t.input;
      const r = py(q.reference, input);
      ran++;
      if (r.status !== 0 || !r.stdout.trim()) {
        failures++;
        console.log(`FAIL gen     ${q.title} [${t.category}] seed=${s}\n  input: ${JSON.stringify(input.slice(0, 200))}\n  ${r.stderr.slice(-300)}`);
        break;
      }
      if (t.kind === 'STATIC' && t.expectedOutput && !outputsMatch(r.stdout, t.expectedOutput)) {
        failures++;
        console.log(`FAIL static  ${q.title}`);
      }
    }
  }
  console.log(`ok   ${q.title.padEnd(42)} ${q.topic.padEnd(16)} (${ran} generated runs)`);
}

for (const [topic, n] of Object.entries(TOPIC_QUESTION_COUNTS)) {
  if (counts[topic] !== n) {
    failures++;
    console.log(`FAIL topic count ${topic}: expected ${n}, have ${counts[topic] || 0}`);
  }
}
console.log(`\n${questions.length} questions, ${failures} failure(s)`);
process.exit(failures ? 1 : 0);
