process.stderr.write('No durable queue adapter or stage providers are configured in this baseline. The in-memory queue cannot be shared between API and worker processes.\n');
process.stderr.write('Use createWorker() with a shared durable store adapter; do not run a standalone worker against MemoryRunStore.\n');
process.exitCode = 1;
