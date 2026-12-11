const base = 'http://127.0.0.1:3060';

const machines = await (await fetch(`${base}/api/machines`)).json();
const providers = await (await fetch(`${base}/api/providers`)).json();
if (!machines.length) throw new Error('no machines');
if (!providers.length) throw new Error('no providers');

const mode = process.argv[2] === 'rw' ? 'rw' : 'ro';
const message = process.argv[3] || '看看这台机器的负载';
const provider = providers.find((item) => item.isDefault) || providers[0];

const response = await fetch(`${base}/api/chat`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ machineId: machines[0].id, providerId: provider.id, mode, message }),
});

if (!response.ok) {
  console.error('HTTP', response.status, await response.text());
  process.exit(1);
}

const reader = response.body.getReader();
const decoder = new TextDecoder();
let buffer = '';
while (true) {
  const { done, value } = await reader.read();
  if (done) break;
  buffer += decoder.decode(value, { stream: true });
  console.log(buffer);
  buffer = '';
}
