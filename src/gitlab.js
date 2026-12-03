const MAX_PAGES = 50
const PER_PAGE = 100
const ERROR_TEXT_LIMIT = 500

const STATUS_HINTS = {
  400: 'GitLab rejected the request parameters.',
  401: 'The token is invalid, expired or revoked.',
  403: 'The token lacks the api scope or the user has no access to this project.',
  404: 'Not found, or the user has no access to it.',
  409: 'Conflict with the current state of the merge request.',
  422: 'GitLab could not process the request.',
}

export class GitLabError extends Error {
  constructor(status, method, path, detail) {
    const hint = STATUS_HINTS[status] ?? ''
    super(`GitLab ${method} ${path} failed with ${status}. ${hint} ${detail}`.replace(/\s+/g, ' ').trim())
    this.name = 'GitLabError'
    this.status = status
  }
}

function parseJson(text) {
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}

function describeError(data, text) {
  const payload = data?.message ?? data?.error ?? text
  const detail = typeof payload === 'string' ? payload : JSON.stringify(payload)
  return detail.length > ERROR_TEXT_LIMIT ? `${detail.slice(0, ERROR_TEXT_LIMIT)}…` : detail
}

export function createGitLabClient({ url, token, fetchImpl = fetch, timeoutMs = 30_000 }) {
  const apiBase = `${url}/api/v4`

  async function request(method, path, { query, body } = {}) {
    const target = new URL(`${apiBase}${path}`)

    for (const [key, value] of Object.entries(query ?? {})) {
      if (value !== undefined) {
        target.searchParams.set(key, String(value))
      }
    }

    const headers = { 'PRIVATE-TOKEN': token, Accept: 'application/json' }

    if (body !== undefined) {
      headers['Content-Type'] = 'application/json'
    }

    let response
    try {
      response = await fetchImpl(target, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        redirect: 'error',
        signal: AbortSignal.timeout(timeoutMs),
      })
    } catch (error) {
      const reason = error.cause?.message ?? error.message
      throw new Error(`GitLab ${method} ${path} failed: ${reason}`)
    }

    const text = await response.text()
    const data = text ? parseJson(text) : null

    if (!response.ok) {
      throw new GitLabError(response.status, method, path, describeError(data, text))
    }

    return { data, headers: response.headers }
  }

  async function getAll(path, query = {}) {
    const items = []
    let page = 1

    for (let index = 0; index < MAX_PAGES; index += 1) {
      const { data, headers } = await request('GET', path, { query: { ...query, per_page: PER_PAGE, page } })
      items.push(...data)

      const next = Number(headers.get('x-next-page'))
      if (!next) {
        return items
      }
      page = next
    }

    throw new Error(`GitLab GET ${path} returned more than ${MAX_PAGES} pages`)
  }

  return {
    get: async (path, query) => (await request('GET', path, { query })).data,
    getAll,
    post: async (path, body) => (await request('POST', path, { body })).data,
    put: async (path, body) => (await request('PUT', path, { body })).data,
  }
}
