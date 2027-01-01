import { createServer } from 'node:http';
import { pathToFileURL } from 'node:url';
import { MemoryRunStore } from './memory-run-store.js';
import { createHttpHandler } from './http-api.js';

const MAX_BODY_BYTES = 64 * 1024;

export function startServer({ port = Number(process.env.PORT ?? 8787), token = process.env.WEBSITE_FACTORY_API_TOKEN } = {}) {
  if (process.env.WEBSITE_FACTORY_ALLOW_MEMORY_STORE !== 'true') {
    throw new Error('Memory storage is for local development only. Configure a durable store before starting a shared service.');
  }
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new RangeError('PORT must be between 0 and 65535');
  const handler = createHttpHandler({ store: new MemoryRunStore(), token });
  const server = createServer(async (request, response) => {
    try {
      const declaredLength = Number(request.headers['content-length'] ?? 0);
      if (declaredLength > MAX_BODY_BYTES) {
        request.resume();
        response.writeHead(413, { 'content-type': 'application/json', 'cache-control': 'no-store' });
        response.end('{"error":{"code":"PAYLOAD_TOO_LARGE","message":"Request body exceeds maximum size"}}');
        return;
      }
      const chunks = [];
      let total = 0;
      for await (const chunk of request) {
        total += chunk.length;
        if (total > MAX_BODY_BYTES) {
          response.writeHead(413, { 'content-type': 'application/json', 'cache-control': 'no-store' });
          response.end('{"error":{"code":"PAYLOAD_TOO_LARGE","message":"Request body exceeds maximum size"}}');
          return;
        }
        chunks.push(chunk);
      }
      const body = Buffer.concat(chunks);
      const webRequest = new Request(`http://${request.headers.host ?? 'localhost'}${request.url}`, {
        method: request.method,
        headers: request.headers,
        body: ['GET', 'HEAD'].includes(request.method ?? 'GET') ? undefined : body
      });
      const webResponse = await handler(webRequest);
      response.writeHead(webResponse.status, Object.fromEntries(webResponse.headers));
      response.end(Buffer.from(await webResponse.arrayBuffer()));
    } catch {
      if (!response.headersSent) response.writeHead(500, { 'content-type': 'application/json' });
      response.end('{"error":{"code":"INTERNAL_ERROR","message":"Internal server error"}}');
    }
  });
  server.listen(port);
  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const server = startServer();
    server.on('listening', () => process.stdout.write(`Website Factory API listening on ${server.address().port}\n`));
  } catch (error) {
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 1;
  }
}
