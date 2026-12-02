import type { Register } from 'claude-code'

const USAGE = 'mcp__self-compact__context_usage'
const COMPACT = 'mcp__self-compact__compact'

type Pending = { focus?: string; note: string; resume: boolean }

export const register: Register = on => {
  // Module state: a reload drops a queued compaction, which is the safe direction.
  let pending: Pending | undefined
  let running = false

  on('session.start', async ($, e, next) => {
    await $.tool.register({
      name: 'context_usage',
      description:
        'How full the context window is: tokens used, the window size and the percentage.',
      isDeferred: false,
      isReadOnly: true,
    })
    await $.tool.register({
      name: 'compact',
      description:
        'Compact the conversation at a natural break, after this turn ends. ' +
        'The call ends your turn. `note` is handed back to you verbatim after compaction: ' +
        'say what you were doing, what is next, and which files hold the state. ' +
        '`focus` tells the summarizer what to keep. `resume: true` starts a new turn ' +
        'with the note as its prompt; leave it false when the work is done or you are ' +
        'waiting on the person.',
      isDeferred: false,
      inputSchema: {
        type: 'object',
        properties: {
          note: { type: 'string' },
          focus: { type: 'string' },
          resume: { type: 'boolean' },
        },
        required: ['note'],
      },
    })
    return next(e)
  })

  // A pure read: answered at tool.call, so it never asks for permission.
  on('tool.call', { tool: USAGE }, async $ => {
    // "summary" estimates locally; it is the only way to see the engine's own threshold.
    const { context } = await $.session.usage({ breakdown: 'summary' })
    const auto = context.breakdown?.autoCompactThreshold
    const text =
      `${context.tokens ?? '?'} of ${context.window} tokens (${context.percent ?? '?'}%); ` +
      (auto === undefined ? 'engine auto-compaction off' : `engine auto-compacts at ${auto}`)
    // A registered tool without an outputSchema takes only a string or array result.
    return { result: text }
  })

  // Answered at tool.run, so the permission check (and the person) still gate it.
  on('tool.run', { tool: COMPACT }, async ($, e) => {
    const input = e as unknown as { agentId?: string; note: string; focus?: string; resume?: boolean }
    // $.session.compact always compacts the main conversation.
    if (input.agentId !== undefined) return { deny: 'Only the main conversation can compact.' }
    pending = { note: input.note, focus: input.focus, resume: input.resume === true }
    return { result: 'Compaction queued; it runs once this turn ends.', isEnd: true }
  })

  // An interrupted turn means the person stepped in: don't compact under them.
  on('turn.complete', ($, e, next) => {
    if (e.agentId === undefined && e.reason !== 'answer') pending = undefined
    return next(e)
  })

  // compact() rejects while a turn runs, so wait for idle.
  on('session.state', ($, e, next) => {
    if (e.status === 'idle' && pending && !running) {
      const job = pending
      running = true
      void (async () => {
        pending = undefined
        try {
          let skip: string | undefined
          try {
            ;({ skip } = await $.session.compact({
              instructions: [job.focus, `Continuation note from before compaction:\n${job.note}`]
                .filter(Boolean)
                .join('\n\n'),
            }))
          } catch (err) {
            // Raced a new turn. Not retried: by the next idle the note is likely stale.
            return $.ui.toast(`self-compact: did not compact (${String(err)})`)
          }
          if (skip) return $.ui.toast(`self-compact: skipped (${skip})`)
          try {
            if (job.resume) await $.prompt.submit({ text: job.note })
            else
              await $.session.append({
                message: { type: 'user', content: [{ type: 'text', text: `Your note from before compaction:\n${job.note}` }] },
              })
          } catch (err) {
            $.ui.toast(`self-compact: compacted, but the note was not delivered (${String(err)})`)
          }
        } finally {
          running = false
        }
      })()
    }
    return next(e)
  })
}
