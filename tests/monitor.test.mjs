import { test } from 'node:test'
import assert from 'node:assert/strict'
import { changes, progress, summarize } from '../src/modules/github/snapshot.ts'

test('A baseline or unchanged poll is silent, a merge is distinct from closing', () => {
  const pull = { id: 1, number: 3, title: 'Feature', state: 'open' }
  const rows = summarize('pulls', [pull])
  assert.deepEqual(changes('pulls', undefined, rows), [])
  assert.deepEqual(changes('pulls', { rows }, rows), [])
  const closed = { ...pull, state: 'closed' }
  assert.equal(summarize('pulls', [closed])[0].state, 'closed')
  const merged = summarize('pulls', [{ ...closed, merged_at: '2026-12-19T10:00:00Z' }])
  assert.deepEqual(changes('pulls', { rows }, merged), ['合并请求 · #3 Feature 已合并'])
})

test('Progress is weighted by milestone issues and labels partial data', () => {
  const rows = summarize('milestones', [
    { id: 1, closed_issues: 1, open_issues: 1 },
    { id: 2, closed_issues: 2, open_issues: 0 },
  ])
  assert.equal(progress({ feeds: { milestones: { rows, more: true } } }), '本页 3/4 · 75%')
  assert.equal(progress({ feeds: { milestones: { rows: [] } } }), '无开放里程碑')
  assert.equal(progress({ feeds: {} }), '暂无数据')
})

test('Issue feed skips PRs, branch updates compare heads, malformed runs fail', () => {
  assert.equal(summarize('issues', [{ id: 1, pull_request: {} }, { id: 2 }]).length, 1)
  const heads = sha => summarize('branches', [{ name: 'main', commit: { sha } }])
  assert.equal(changes('branches', { rows: heads('abc') }, heads('def')).length, 1)
  assert.throws(() => summarize('actions', {}))
  assert.equal(summarize('actions', { workflow_runs: [{ id: 1, conclusion: 'failure' }] })[0].state, 'failure')
})
