import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { readConfig } from '../src/config.js'
import { resolveMergeRequest } from '../src/target.js'

describe('readConfig', () => {
  it('requires url and token', () => {
    assert.throws(() => readConfig({}), /GITLAB_URL, GITLAB_TOKEN/)
  })

  it('strips trailing slash and /api/v4', () => {
    const config = readConfig({ GITLAB_URL: 'https://git.example.com/gitlab/api/v4/', GITLAB_TOKEN: 't' })
    assert.equal(config.url, 'https://git.example.com/gitlab')
    assert.equal(config.readOnly, false)
  })

  it('enables read-only mode', () => {
    assert.equal(readConfig({ GITLAB_URL: 'https://git.example.com', GITLAB_TOKEN: 't', GITLAB_READ_ONLY: 'true' }).readOnly, true)
  })

  it('rejects other protocols', () => {
    assert.throws(() => readConfig({ GITLAB_URL: 'ftp://git.example.com', GITLAB_TOKEN: 't' }), /http or https/)
  })
})

describe('resolveMergeRequest', () => {
  it('parses a URL on a GitLab under a relative path', () => {
    assert.deepEqual(resolveMergeRequest({ url: 'https://git.example.com/gitlab/group/sub/project/-/merge_requests/42#note_1' }, 'https://git.example.com/gitlab'), {
      project: 'group/sub/project',
      iid: 42,
    })
  })

  it('accepts project and iid', () => {
    assert.deepEqual(resolveMergeRequest({ project: 'redo/frontend', iid: 3 }, 'https://git.example.com'), { project: 'redo/frontend', iid: 3 })
  })
})
