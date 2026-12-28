import { assert, test } from 'orca/testing'
import type { HandoffWorkspace } from '../protocol.ts'
import { branchNote, deliveryNote, typeAhead, workspaceOption } from './chatView.ts'

const ws = (over: Partial<HandoffWorkspace>): HandoffWorkspace => ({ workspaceId: 'w', name: 'demo', branch: 'main', onHeadBranch: false, changes: 0, ...over })

test('the form says which branch the workspace is on and warns about uncommitted files', () => {
  assert.equal(branchNote(ws({ branch: 'feat', onHeadBranch: true, changes: null }), 'feat').tone, 'ok')
  const clean = branchNote(ws({}), 'feat')
  assert.equal(clean.tone, 'info')
  assert.ok(clean.text.includes('main') && clean.text.includes('feat'))
  const dirty = branchNote(ws({ changes: 2 }), 'feat')
  assert.equal(dirty.tone, 'warn')
  assert.ok(dirty.text.includes('2'))
  // git could not say: never claims the workspace is clean.
  const unknown = branchNote(ws({ changes: null }), 'feat')
  assert.equal(unknown.tone, 'info')
  assert.notEqual(unknown.text, clean.text)
})

test('the form says how a running agent gets the message, and that a busy one is not interrupted', () => {
  const note = (kind: 'chat' | 'terminal', state: 'idle' | 'working', canSend = true) => deliveryNote({ kind, state, label: 'Codex' }, canSend)
  const all = [note('chat', 'idle'), note('chat', 'working'), note('terminal', 'idle'), note('terminal', 'working')]
  assert.equal(new Set(all).size, 4)
  assert.ok(all.every((text) => text.includes('Codex')))
  // Without the orca command it promises a copy, never a delivery.
  assert.equal(note('chat', 'idle', false), note('terminal', 'working', false))
})

test('a workspace in the list says its branch and the state that matters', () => {
  const head = workspaceOption(ws({ name: 'feat', branch: 'feat', onHeadBranch: true, changes: null }))
  assert.ok(head.detail?.startsWith('feat · '))
  // The closed field does not repeat a branch named like the workspace.
  assert.equal(head.aside, undefined)
  assert.equal(workspaceOption(ws({})).aside, 'main')
  assert.ok(workspaceOption(ws({ changes: 3 })).detail?.includes('3'))
  const states = [head, ...[0, 1, 3, null].map((changes) => workspaceOption(ws({ name: 'feat', branch: 'feat', changes })))].map((o) => o.detail)
  assert.equal(new Set(states).size, 5)
})

test('typing in a list finds the option, and one repeated letter walks its matches', () => {
  const labels = ['Claude', 'Codex', 'Antigravity', 'Devin']
  assert.equal(typeAhead(labels, 0, 'c'), 1)
  assert.equal(typeAhead(labels, 1, 'cc'), 0)
  assert.equal(typeAhead(labels, 0, 'co'), 1)
  assert.equal(typeAhead(labels, 1, 'co'), 1)
  assert.equal(typeAhead(labels, 3, 'D'), 3)
  assert.equal(typeAhead(labels, 0, 'x'), -1)
  assert.equal(typeAhead(['Claude'], 0, 'c'), 0)
})
