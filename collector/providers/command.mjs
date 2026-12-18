import { run } from '../lib/exec.mjs';

export default {
  type: 'command',
  async collect(opts) {
    if (!opts.command) throw new Error('command provider needs "command"');
    const key = opts.key || 'custom';
    const r = await run(opts.command, opts.args || [], opts.timeout_ms || 30000);
    if (r.missing) return { skip: true, reason: r.error };
    if (!r.ok) return { sources: { [key]: { ok: false, via: 'command', error: r.error } } };
    const parsed = JSON.parse(r.stdout);
    return { sources: parsed && parsed.sources ? parsed.sources : { [key]: parsed } };
  },
};
