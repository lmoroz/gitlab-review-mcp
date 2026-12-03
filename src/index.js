#!/usr/bin/env node
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { readConfig } from './config.js'
import { createServer } from './server.js'

try {
  const server = createServer(readConfig(process.env))
  await server.connect(new StdioServerTransport())
} catch (error) {
  console.error(`gitlab-review-mcp: ${error.message}`)
  process.exit(1)
}
