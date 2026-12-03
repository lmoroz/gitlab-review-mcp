const TRUE_VALUES = new Set(['1', 'true', 'yes'])

export function readConfig(env) {
  const rawUrl = env.GITLAB_URL?.trim()
  const token = env.GITLAB_TOKEN?.trim()
  const missing = [!rawUrl && 'GITLAB_URL', !token && 'GITLAB_TOKEN'].filter(Boolean)

  if (missing.length > 0) {
    throw new Error(`Missing environment variables: ${missing.join(', ')}`)
  }

  let parsed
  try {
    parsed = new URL(rawUrl)
  } catch {
    throw new Error(`GITLAB_URL is not a valid URL: ${rawUrl}`)
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error(`GITLAB_URL must use http or https: ${rawUrl}`)
  }

  const pathname = parsed.pathname.replace(/\/+$/, '').replace(/\/api\/v4$/, '')

  return {
    url: `${parsed.origin}${pathname}`,
    token,
    readOnly: TRUE_VALUES.has(env.GITLAB_READ_ONLY?.trim().toLowerCase() ?? ''),
  }
}
