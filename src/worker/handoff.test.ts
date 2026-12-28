import { assert, test } from 'orca/testing'
import type { ChatAttachment } from '../protocol.ts'
import { AgentMessenger, HANDOFF_INSTRUCTIONS, handoffPrompt, orcaCommand, type Handoff } from './chat.ts'
import { CommandError, type RunOptions } from './exec.ts'

const PR = { number: 7, title: 'Add c', url: 'https://github.com/octo/demo/pull/7', headRefName: 'feat', baseRefName: 'main' }
const handoff = (over: Partial<Handoff> = {}): Handoff => ({
  slug: 'octo/demo',
  pr: PR,
  gitlab: false,
  target: { branch: 'feat', onHeadBranch: true, changes: null },
  instructions: 'Fix it',
  attachments: [],
  answer: '',
  ...over
})

test('on the PR branch there is nothing to check out, and the instructions come last', () => {
  const prompt = handoffPrompt(handoff())
  assert.ok(prompt.includes('checked out on the PR head branch'))
  assert.ok(!prompt.includes('gh pr checkout'))
  assert.ok(prompt.endsWith('Fix it'))
  assert.ok(handoffPrompt(handoff({ instructions: '  ' })).endsWith(HANDOFF_INSTRUCTIONS))
})

test('with uncommitted changes the agent is told to stop and ask, never to check out', () => {
  const prompt = handoffPrompt(handoff({ target: { branch: 'wip', onHeadBranch: false, changes: 3 } }))
  assert.ok(prompt.includes('on branch wip'))
  assert.ok(prompt.includes('Do not switch branches, stash, commit or discard them: stop and ask the user'))
  assert.ok(!prompt.includes('gh pr checkout'))
})

test('off the PR branch, clean or unknown, the agent checks git status before the checkout', () => {
  for (const changes of [0, null]) {
    const prompt = handoffPrompt(handoff({ target: { branch: 'main', onHeadBranch: false, changes } }))
    assert.ok(prompt.indexOf('run `git status`') > 0)
    assert.ok(prompt.indexOf('gh pr checkout 7') > prompt.indexOf('run `git status`'))
  }
})

test('with several gh accounts every command names the login of the repo, never a token', () => {
  const account = { login: 'erin', host: 'github.com', variable: 'GH_TOKEN' }
  const prompt = handoffPrompt(handoff({ account, target: { branch: 'main', onHeadBranch: false, changes: 0 } }))
  const as = 'GH_TOKEN="$(gh auth token --hostname github.com --user erin)" '
  for (const command of ['gh pr checkout 7', 'gh pr view 7 ', 'gh pr diff 7 ']) assert.ok(prompt.includes(as + command), command)
  assert.ok(!handoffPrompt(handoff()).includes('GH_TOKEN'))
  assert.ok(!handoffPrompt(handoff({ account, gitlab: true })).includes('GH_TOKEN'))
})

test('a GitLab merge request gets glab commands with its project URL', () => {
  const prompt = handoffPrompt(
    handoff({
      gitlab: true,
      slug: 'git.example.com/team/demo',
      pr: { ...PR, url: 'https://git.example.com/team/demo/-/merge_requests/7' },
      target: { branch: 'main', onHeadBranch: false, changes: 0 }
    })
  )
  assert.ok(prompt.includes('GitLab merge request git.example.com/team/demo!7'))
  assert.ok(prompt.includes('glab mr checkout 7'))
  assert.ok(prompt.includes('glab mr view 7 --repo https://git.example.com/team/demo --comments'))
  assert.ok(!/\bgh pr\b/.test(prompt))
})

test('the selected lines and the last answer go along, fenced past their own backticks', () => {
  const lines: ChatAttachment = { kind: 'lines', path: 'src/a.ts', side: 'RIGHT', startLine: 2, endLine: 3, code: 'a\n```\nb' }
  const prompt = handoffPrompt(handoff({ attachments: [lines], answer: 'Looks **fine**' }))
  assert.ok(prompt.includes('src/a.ts'))
  assert.ok(prompt.includes('````\na\n```\nb\n````'))
  assert.ok(prompt.includes('```\nLooks **fine**\n```'))
  assert.ok(prompt.endsWith('Fix it'))
})

test('a running agent is told to finish first, and one in a terminal not to answer by mail', () => {
  const dirty = { branch: 'wip', onHeadBranch: false, changes: 3 }
  const terminal = handoffPrompt(handoff({ running: 'terminal', target: dirty }))
  assert.ok(terminal.includes('finish it first'))
  assert.ok(terminal.includes('not by agent mail'))
  assert.ok(terminal.includes('stop and ask the user'))
  assert.ok(!handoffPrompt(handoff({ running: 'chat' })).includes('agent mail'))
  assert.ok(!handoffPrompt(handoff()).includes('finish it first'))
})

/** A stand-in for the `orca` command: records how it is run and answers `reply`. */
function fakeOrca(reply: unknown) {
  const calls: { file: string; args: string[]; input?: string }[] = []
  const messenger = new AgentMessenger({
    orca: async () => '/fake/orca',
    run: async (file: string, args: readonly string[], options: RunOptions = {}) => {
      calls.push({ file, args: [...args], input: options.input })
      if (reply instanceof Error) throw reply
      return { stdout: typeof reply === 'string' ? reply : JSON.stringify(reply), stderr: '' }
    }
  })
  return { calls, messenger }
}
const refusal = (code: string) => new CommandError('orca failed', { exitCode: 1, stdout: JSON.stringify({ ok: false, error: { code, message: `because ${code}` } }) })
const HOSTILE = 'Fix "it"; $(touch /tmp/x) `id`\n--now'
const CHAT = { kind: 'chat' as const, id: 'orca_session_id:11111111-2222-3333-4444-555555555555' }
const TERM = { kind: 'terminal' as const, id: 'term_abc-1' }

test('a chat gets the text as one argument, never as an interrupt', async () => {
  const { calls, messenger } = fakeOrca({ ok: true, result: { status: 'accepted', receipt: { delivery: 'admitted_queued' } } })
  assert.deepEqual(await messenger.send(CHAT, 'PR', HOSTILE), { status: 'queued' })
  assert.deepEqual(calls, [{ file: '/fake/orca', args: ['agent', 'send', '--id', CHAT.id, '--text', HOSTILE, '--json'], input: undefined }])
  const idle = fakeOrca({ result: { status: 'accepted', receipt: { delivery: 'admitted_submitted' } } })
  assert.deepEqual(await idle.messenger.send(CHAT, 'PR', 'x'), { status: 'accepted' })
})

test('a terminal agent gets mail on stdin, signed by the plugin, with what Orca says about holding it', async () => {
  const { calls, messenger } = fakeOrca({ result: { messageId: 'msg_1', warnings: ['Held: it has a draft.'] } })
  assert.deepEqual(await messenger.send(TERM, 'Pull request octo/demo#7', HOSTILE), { status: 'mail', note: 'Held: it has a draft.' })
  assert.equal(calls.length, 1)
  assert.equal(calls[0].input, HOSTILE)
  assert.ok(!calls[0].args.includes(HOSTILE))
  assert.deepEqual(calls[0].args.slice(0, 6), ['orchestration', 'send', '--from', 'pr-review-plugin', '--to', TERM.id])
})

test('only a clear refusal counts as not sent; a lost answer is unknown', async () => {
  const status = async (reply: unknown) => (await fakeOrca(reply).messenger.send(CHAT, 'PR', 'x')).status
  assert.equal(await status(refusal('incompatible_runtime')), 'failed')
  assert.equal(await status(new CommandError('spawn', { exitCode: 'ENOENT' })), 'failed')
  assert.equal(await status(refusal('runtime_timeout')), 'unknown')
  assert.equal(await status(new CommandError('killed', { code: 'timeout' })), 'unknown')
  assert.equal(await status('not json'), 'unknown')
  assert.equal(await status({ result: {} }), 'unknown')
})

test('a message never goes to a group, a run or a bot', async () => {
  const { calls, messenger } = fakeOrca({})
  for (const id of ['@all', 'run:1', 'dispatch:1', 'bot:x', '--help', '']) {
    assert.equal((await messenger.send({ kind: 'terminal', id }, 'PR', 'x')).status, 'failed')
    assert.equal((await messenger.send({ kind: 'chat', id }, 'PR', 'x')).status, 'failed')
  }
  assert.equal(calls.length, 0)
})

test('on Linux the command is orca-ide, since orca is the screen reader there', () => {
  assert.equal(orcaCommand('linux'), 'orca-ide')
  assert.equal(orcaCommand('darwin'), 'orca')
  assert.equal(orcaCommand('win32'), 'orca')
})
