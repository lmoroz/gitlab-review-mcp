import { createRequire } from 'node:module'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { createGitLabClient } from './gitlab.js'
import { registerTools } from './tools.js'

const { name, version } = createRequire(import.meta.url)('../package.json')

export function createServer(config, { fetchImpl } = {}) {
  const server = new McpServer({ name, version })
  const client = createGitLabClient({ url: config.url, token: config.token, fetchImpl })

  registerTools(server, client, { baseUrl: config.url, readOnly: config.readOnly })

  return server
}
