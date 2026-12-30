import { execFileSync } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';

const certsDir = path.join(process.cwd(), 'storage', 'certs');
const keyPath = path.join(certsDir, 'localhost.key');
const certPath = path.join(certsDir, 'localhost.crt');

fs.mkdirSync(certsDir, { recursive: true });

const ips = new Set(['127.0.0.1']);
const nets = os.networkInterfaces();
for (const name of Object.keys(nets)) {
  for (const net of nets[name] || []) {
    if (net.family === 'IPv4' && !net.internal) {
      ips.add(net.address);
    }
  }
}

const sanEntries = [
  'DNS:localhost',
  ...Array.from(ips).map((ip) => `IP:${ip}`),
].join(',');

try {
  execFileSync(
    'openssl',
    [
      'req',
      '-x509',
      '-newkey',
      'rsa:2048',
      '-nodes',
      '-keyout',
      keyPath,
      '-out',
      certPath,
      '-days',
      '365',
      '-subj',
      '/CN=FootballLiveStudio',
      '-addext',
      `subjectAltName=${sanEntries}`,
    ],
    { stdio: 'inherit' },
  );
  console.log('\nLocal HTTPS certificate generated successfully:');
  console.log('  CERT:', certPath);
  console.log('  KEY: ', keyPath);
  console.log('  SANs:', sanEntries);
  console.log('\nSet ENABLE_LOCAL_HTTPS=true in .env to enable HTTPS for mobile camera access over LAN.');
} catch (err) {
  console.error('\nFailed to generate self-signed certificate. Ensure OpenSSL is installed.');
  console.error('Alternatively, install mkcert and run: mkcert -cert-file storage/certs/localhost.crt -key-file storage/certs/localhost.key localhost', Array.from(ips).join(' '));
  process.exit(1);
}
