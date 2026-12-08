// Used by verify-zones.sh. Runs inside a service container (piped to `node -`), authenticates
// to Redis as that service's own ACL user with its own Docker secret, sends one command and
// prints the first line of the reply. ADR-0008, ADR-0020.
//
//   PROBE_HOST=172.31.7.20 PROBE_USER=gateway PROBE_SECRET=edge_redis_gateway_password \
//     node - SET nonce:x 1 EX 5 NX
'use strict';
const fs = require('node:fs');
const net = require('node:net');

const { PROBE_HOST, PROBE_USER, PROBE_SECRET } = process.env;
if (!PROBE_HOST || !PROBE_USER || !/^[a-z_]+$/.test(PROBE_SECRET ?? '')) {
  console.log('bad-probe-arguments');
  process.exit(0);
}
const command = process.argv.slice(2);
const password = fs.readFileSync(`/run/secrets/${PROBE_SECRET}`, 'utf8').trim();

function encode(args) {
  const parts = args.map((a) => '$' + Buffer.byteLength(a) + '\r\n' + a + '\r\n');
  return '*' + args.length + '\r\n' + parts.join('');
}

const socket = net.connect({ host: PROBE_HOST, port: 6379, timeout: 3000 }, () => {
  socket.write(encode(['AUTH', PROBE_USER, password]) + encode(command));
});

let buffer = '';
socket.on('data', (chunk) => {
  buffer += chunk;
  const lines = buffer.split('\r\n');
  if (lines[0] !== '+OK' && lines.length > 1) {
    // AUTH (or the connection) was refused: report the first word only.
    console.log('REFUSED ' + (lines[0] ?? '').split(' ')[0]);
    process.exit(0);
  }
  if (lines.length > 2) {
    console.log(lines[1]);
    process.exit(0);
  }
});
socket.on('error', (e) => {
  console.log(e.code);
  process.exit(0);
});
socket.on('timeout', () => {
  console.log('timeout');
  process.exit(0);
});
