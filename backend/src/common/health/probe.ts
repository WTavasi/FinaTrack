// Container health probe (Docker HEALTHCHECK). Connects only to the service's own
// bound address; it is not an outbound call, so it is exempt from the egress rules.
// eslint-disable-next-line no-restricted-imports -- local liveness probe, not outbound HTTP (ADR-0009 exemption)
import { request } from 'node:http';

const host = process.env.HOST ?? '127.0.0.1';
const port = Number(process.env.PORT ?? '3000');

const req = request({ host, port, path: '/health', method: 'GET', timeout: 2000 }, (res) => {
  res.resume();
  process.exit(res.statusCode === 200 ? 0 : 1);
});
req.on('timeout', () => req.destroy());
req.on('error', () => process.exit(1));
req.end();
