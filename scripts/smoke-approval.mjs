const base = 'http://127.0.0.1:3060';

const machines = await (await fetch(`${base}/api/machines`)).json();
const providers = await (await fetch(`${base}/api/providers`)).json();
const provider = providers.find((item) => item.isDefault) || providers[0];

const response = await fetch(`${base}/api/chat`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
    machineId: machines[0].id,
    providerId: provider.id,
    mode: 'rw',
    message: '帮我写文件到 /tmp/mock-test',
  }),
});

if (!response.ok) {
  console.error('HTTP', response.status, await response.text());
  process.exit(1);
}

const reader = response.body.getReader();
const decoder = new TextDecoder();
let buffer = '';

async function handleBlock(block) {
  let event = 'message';
  const dataLines = [];
  for (const line of block.split('\n')) {
    if (line.startsWith('event:')) event = line.slice(6).trim();
    else if (line.startsWith('data:')) dataLines.push(line.slice(5).trim());
  }
  if (!dataLines.length) return;
  const data = JSON.parse(dataLines.join('\n'));
  console.log(`\n=== ${event} ===`);
  console.log(JSON.stringify(data));
  if (event === 'approval_required') {
    console.log('>>> approving', data.id);
    const approved = await fetch(`${base}/api/approvals/${data.id}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ approved: true }),
    });
    console.log('>>> approval response', approved.status, await approved.text());
  }
}

while (true) {
  const { done, value } = await reader.read();
  if (done) break;
  buffer += decoder.decode(value, { stream: true });
  let split = buffer.indexOf('\n\n');
  while (split >= 0) {
    const block = buffer.slice(0, split);
    buffer = buffer.slice(split + 2);
    await handleBlock(block);
    split = buffer.indexOf('\n\n');
  }
}
