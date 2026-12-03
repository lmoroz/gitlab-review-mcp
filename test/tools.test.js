import assert from 'node:assert/strict'
import { after, before, beforeEach, describe, it } from 'node:test'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { createServer } from '../src/server.js'
import { HEAD_SHA, MR_PATH, TOKEN, startFakeGitLab } from './fake-gitlab.js'

const WRITE_TOOLS = ['create_diff_comment', 'create_general_comment', 'reply_to_discussion', 'resolve_discussion']
const READ_TOOLS = [
  'get_merge_request',
  'list_merge_request_versions',
  'get_merge_request_diffs',
  'list_discussions',
  'find_merge_requests',
  'get_current_user',
]

async function connect(config) {
  const server = createServer(config)
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
  await server.connect(serverTransport)
  const client = new Client({ name: 'test', version: '0.0.0' })
  await client.connect(clientTransport)
  return client
}

function parse(result) {
  assert.equal(result.isError, undefined, result.content[0].text)
  return JSON.parse(result.content[0].text)
}

function errorText(result) {
  assert.equal(result.isError, true)
  return result.content[0].text
}

describe('gitlab-review-mcp tools', () => {
  let gitlab
  let client
  const mr = { project: 'group/project', iid: 7 }

  before(async () => {
    gitlab = await startFakeGitLab()
    client = await connect({ url: gitlab.baseUrl, token: TOKEN, readOnly: false })
  })

  after(async () => {
    await client.close()
    await gitlab.close()
  })

  beforeEach(() => {
    gitlab.requests.length = 0
  })

  it('lists read and write tools', async () => {
    const { tools } = await client.listTools()
    assert.deepEqual(tools.map((tool) => tool.name).sort(), [...READ_TOOLS, ...WRITE_TOOLS].sort())
  })

  it('omits write tools in read-only mode', async () => {
    const readOnlyClient = await connect({ url: gitlab.baseUrl, token: TOKEN, readOnly: true })
    const { tools } = await readOnlyClient.listTools()
    await readOnlyClient.close()
    assert.deepEqual(tools.map((tool) => tool.name).sort(), [...READ_TOOLS].sort())
  })

  it('reads a merge request by URL and sends the token header', async () => {
    const data = parse(await client.callTool({ name: 'get_merge_request', arguments: { url: `${gitlab.baseUrl}/group/project/-/merge_requests/7/diffs?view=inline` } }))
    assert.equal(data.diff_refs.head_sha, HEAD_SHA)
    assert.equal(data.author, 'author')
    assert.equal(gitlab.requests[0].path, MR_PATH)
    assert.equal(gitlab.requests[0].token, TOKEN)
  })

  it('refuses a URL of another GitLab host', async () => {
    const text = errorText(await client.callTool({ name: 'get_merge_request', arguments: { url: 'https://evil.example.com/group/project/-/merge_requests/7' } }))
    assert.match(text, /configured for/)
    assert.equal(gitlab.requests.length, 0)
  })

  it('requires url or project with iid', async () => {
    const text = errorText(await client.callTool({ name: 'get_merge_request', arguments: { project: 'group/project' } }))
    assert.match(text, /Pass either url/)
  })

  it('collects all diff pages and filters by path', async () => {
    const all = parse(await client.callTool({ name: 'get_merge_request_diffs', arguments: mr }))
    assert.equal(all.total_files, 2)
    assert.equal(all.files.length, 2)
    assert.equal(all.diff_refs.head_sha, HEAD_SHA)

    const filtered = parse(await client.callTool({ name: 'get_merge_request_diffs', arguments: { ...mr, paths: ['b.js'], summary_only: true } }))
    assert.deepEqual(filtered.files.map((file) => file.new_path), ['c.js'])
    assert.equal(filtered.files[0].diff, undefined)
  })

  it('finds merge requests by source branch with default filters', async () => {
    const found = parse(await client.callTool({ name: 'find_merge_requests', arguments: { project: '/group/project/', source_branch: 'feature/x' } }))
    assert.deepEqual(found.map((mr) => mr.iid), [7])
    assert.equal(found[0].web_url, `${gitlab.baseUrl}/group/project/-/merge_requests/7`)

    const { query } = gitlab.requests[0]
    assert.equal(gitlab.requests[0].path, '/api/v4/projects/group%2Fproject/merge_requests')
    assert.equal(query.get('source_branch'), 'feature/x')
    assert.equal(query.get('state'), 'opened')
    assert.equal(query.get('per_page'), '20')
    assert.equal(query.has('target_branch'), false)
  })

  it('returns the token owner without email', async () => {
    const user = parse(await client.callTool({ name: 'get_current_user', arguments: {} }))
    assert.deepEqual(user, { id: 42, username: 'reviewer', name: 'Reviewer' })
  })

  it('lists versions', async () => {
    const versions = parse(await client.callTool({ name: 'list_merge_request_versions', arguments: mr }))
    assert.equal(versions[0].head_commit_sha, HEAD_SHA)
  })

  it('hides system notes and filters unresolved threads', async () => {
    const all = parse(await client.callTool({ name: 'list_discussions', arguments: mr }))
    assert.deepEqual(all.map((discussion) => discussion.id), ['d-open', 'd-done'])
    assert.equal(all[0].notes[0].position.new_line, 1)

    const withSystem = parse(await client.callTool({ name: 'list_discussions', arguments: { ...mr, include_system: true } }))
    assert.equal(withSystem.length, 3)

    const open = parse(await client.callTool({ name: 'list_discussions', arguments: { ...mr, only_unresolved: true } }))
    assert.deepEqual(open.map((discussion) => discussion.id), ['d-open'])
  })

  it('posts a diff comment with the position taken from diff_refs', async () => {
    const data = parse(
      await client.callTool({ name: 'create_diff_comment', arguments: { ...mr, body: 'Fix it', head_sha: HEAD_SHA.slice(0, 8), new_path: 'a.js', new_line: 1 } }),
    )
    assert.equal(data.discussion_id, 'd-new')
    assert.match(data.web_url, /merge_requests\/7#note_99$/)

    const post = gitlab.requests.find((request) => request.method === 'POST')
    assert.deepEqual(post.body, {
      body: 'Fix it',
      position: { position_type: 'text', base_sha: 'aaaaaaa', start_sha: 'bbbbbbb', head_sha: HEAD_SHA, old_path: 'a.js', new_path: 'a.js', new_line: 1 },
    })
  })

  it('refuses a diff comment against a stale head_sha without posting', async () => {
    const text = errorText(await client.callTool({ name: 'create_diff_comment', arguments: { ...mr, body: 'x', head_sha: 'deadbeef', new_path: 'a.js', new_line: 1 } }))
    assert.match(text, /changed since it was read/)
    assert.equal(gitlab.requests.some((request) => request.method === 'POST'), false)
  })

  it('refuses a diff comment without line numbers', async () => {
    const text = errorText(await client.callTool({ name: 'create_diff_comment', arguments: { ...mr, body: 'x', head_sha: HEAD_SHA, new_path: 'a.js' } }))
    assert.match(text, /new_line, old_line/)
    assert.equal(gitlab.requests.length, 0)
  })

  it('posts a general thread without position', async () => {
    parse(await client.callTool({ name: 'create_general_comment', arguments: { ...mr, body: 'Summary' } }))
    const post = gitlab.requests.find((request) => request.method === 'POST')
    assert.deepEqual(post.body, { body: 'Summary' })
  })

  it('replies to a thread', async () => {
    const data = parse(await client.callTool({ name: 'reply_to_discussion', arguments: { ...mr, discussion_id: 'd-open', body: 'Done' } }))
    assert.equal(data.note_id, 100)
    assert.equal(gitlab.requests.at(-1).path, `${MR_PATH}/discussions/d-open/notes`)
    assert.deepEqual(gitlab.requests.at(-1).body, { body: 'Done' })
  })

  it('resolves and reopens a thread', async () => {
    const resolved = parse(await client.callTool({ name: 'resolve_discussion', arguments: { ...mr, discussion_id: 'd-open' } }))
    assert.equal(resolved.resolved, true)
    assert.deepEqual(gitlab.requests.at(-1).body, { resolved: true })

    const reopened = parse(await client.callTool({ name: 'resolve_discussion', arguments: { ...mr, discussion_id: 'd-open', resolved: false } }))
    assert.equal(reopened.resolved, false)
  })

  it('explains GitLab errors without leaking the token', async () => {
    gitlab.override('POST', `${MR_PATH}/discussions`, { status: 400, data: { message: { line_code: ["can't be blank"] } } })
    const text = errorText(await client.callTool({ name: 'create_diff_comment', arguments: { ...mr, body: 'x', head_sha: HEAD_SHA, new_path: 'a.js', new_line: 500 } }))
    assert.match(text, /failed with 400/)
    assert.match(text, /line_code/)
    assert.doesNotMatch(text, new RegExp(TOKEN))
  })

  it('reports a rejected token', async () => {
    const badClient = await connect({ url: gitlab.baseUrl, token: 'wrong', readOnly: false })
    const text = errorText(await badClient.callTool({ name: 'get_merge_request', arguments: mr }))
    await badClient.close()
    assert.match(text, /401.*invalid, expired or revoked/)
    assert.doesNotMatch(text, /wrong/)
  })

  it('does not follow redirects', async () => {
    gitlab.override('GET', MR_PATH, { status: 302, headers: { Location: `${gitlab.baseUrl}/redirected` } })
    gitlab.override('GET', '/redirected', { status: 200, data: { iid: 7 } })
    const text = errorText(await client.callTool({ name: 'get_merge_request', arguments: mr }))
    assert.match(text, /failed/)
    assert.deepEqual(gitlab.requests.map((request) => request.path), [MR_PATH])
  })
})
