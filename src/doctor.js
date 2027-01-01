const checks = [
  ['Node.js >=22', Number(process.versions.node.split('.')[0]) >= 22],
  ['API token configured', typeof process.env.WEBSITE_FACTORY_API_TOKEN === 'string' && process.env.WEBSITE_FACTORY_API_TOKEN.length >= 32],
  ['memory store explicitly enabled for local use', process.env.WEBSITE_FACTORY_ALLOW_MEMORY_STORE === 'true']
];
for (const [label, ok] of checks) process.stdout.write(`${ok ? 'PASS' : 'WARN'} ${label}\n`);
process.stdout.write('NOTE: this reconstructed baseline has no durable database or live provider configured.\n');
if (!checks[0][1]) process.exitCode = 1;
