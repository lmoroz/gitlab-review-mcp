const MERGE_REQUEST_PATH = /^\/(.+?)\/(?:-\/)?merge_requests\/(\d+)(?:[/?#]|$)/

export function resolveMergeRequest({ url, project, iid }, baseUrl) {
  if (url) {
    let parsed
    try {
      parsed = new URL(url)
    } catch {
      throw new Error(`Not a valid merge request URL: ${url}`)
    }

    const base = new URL(baseUrl)
    if (parsed.origin !== base.origin) {
      throw new Error(`Merge request URL points to ${parsed.origin}, but this server is configured for ${base.origin}`)
    }

    const basePath = base.pathname.replace(/\/+$/, '')
    let pathname = decodeURIComponent(parsed.pathname)
    if (basePath && pathname.startsWith(`${basePath}/`)) {
      pathname = pathname.slice(basePath.length)
    }

    const match = MERGE_REQUEST_PATH.exec(pathname)
    if (!match) {
      throw new Error(`Cannot find project and merge request number in URL: ${url}`)
    }

    return { project: match[1], iid: Number(match[2]) }
  }

  if (project && iid) {
    return { project: String(project), iid }
  }

  throw new Error('Pass either url, or both project and iid')
}

export function mergeRequestPath({ project, iid }) {
  return `/projects/${encodeURIComponent(project)}/merge_requests/${iid}`
}
