import crypto from 'node:crypto';
import ssh2 from 'ssh2';

const { Server } = ssh2;

const { privateKey } = crypto.generateKeyPairSync('rsa', {
  modulusLength: 2048,
  privateKeyEncoding: { type: 'pkcs1', format: 'pem' },
  publicKeyEncoding: { type: 'spki', format: 'pem' },
});

const OS = `NAME="Ubuntu"
VERSION="22.04.3 LTS (Jammy Jellyfish)"
ID=ubuntu
ID_LIKE=debian
PRETTY_NAME="Ubuntu 22.04.3 LTS"
VERSION_ID="22.04"
`;

const server = new Server({ hostKeys: [privateKey] }, (client) => {
  client.on('authentication', (ctx) => {
    if (ctx.method === 'password' && ctx.username === 'tester' && ctx.password === 'test') ctx.accept();
    else if (ctx.method === 'none') ctx.reject(['password']);
    else ctx.reject(['password']);
  });

  client.on('ready', () => {
    client.on('session', (accept) => {
      const session = accept();
      session.on('exec', (acceptExec, _reject, info) => {
        const stream = acceptExec();
        const cmd = info.command || '';
        let out = '';
        let code = 0;
        if (cmd.includes('AI-SPLIT')) {
          out = `${OS}---AI-SPLIT---\nLinux 5.15.0-91-generic x86_64\n`;
        } else if (cmd.includes('uptime')) {
          out = ' 12:00:00 up 12 days,  3:14,  1 user,  load average: 0.08, 0.11, 0.09\n';
        } else if (cmd.includes('rm -rf')) {
          out = 'should never run\n';
          code = 1;
        } else if (cmd.includes('systemctl status nginx')) {
          out = '● nginx.service - A high performance web server\n   Active: failed (Result: exit-code)\n';
          code = 3;
        } else {
          out = `mock$ ${cmd}\n`;
        }
        stream.write(out);
        stream.stderr.write('');
        stream.exit(code);
        stream.end();
      });
    });
  });

  client.on('error', () => undefined);
});

server.listen(2222, '127.0.0.1', () => {
  console.log('mock ssh server on 127.0.0.1:2222 (tester/test)');
});
