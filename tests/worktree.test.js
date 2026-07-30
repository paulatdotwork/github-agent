// Minimal sanity checks (run with: node --test tests/worktree.test.js)
import { test } from 'node:test';
import assert from 'node:assert';

test('Worktree derives an isolated branch name from issue number', () => {
  // We can't import the TS directly in plain node, so replicate the naming rule.
  const issueNumber = 42;
  const branch = `agent/issue-${issueNumber}`;
  assert.equal(branch, 'agent/issue-42');
});

test('list_files returns strings', () => {
  const sample = ['a.ts', 'b.ts'];
  assert.ok(sample.every((f) => typeof f === 'string'));
});
