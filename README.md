# self-compact

A Claude Code mod that lets Claude manage its own context. With it, Claude can check how full
its context window is and compact the conversation at a natural break, such as a switch between
tasks. Without it, compaction happens wherever the token limit is hit. Before compacting, Claude
writes a note for itself. After compaction, the note is handed back, either as a message or, if
Claude asks, as a new prompt that starts the next turn on its own.

## Tools

The mod gives Claude two tools:

- **`context_usage`**: reports how many tokens are used out of the window size, as a
  percentage, and the token count at which the engine compacts automatically. It is read-only,
  so it never asks for permission.
- **`compact`**: queues a compaction and ends the turn. Compaction runs once the session is
  idle. It takes these inputs:
  - `note` (required): what Claude was doing, what comes next, and which files hold the state.
    Claude gets this back verbatim after compaction.
  - `focus` (optional): tells the summarizer what to keep.
  - `resume` (optional, defaults to false): when true, the note is submitted as a new prompt,
    so Claude carries on without anyone typing. When false, the note is added to the
    conversation and Claude waits for you.

`compact` goes through the normal permission check, so you can approve or deny each compaction.

### Behaviour notes

- Only the main conversation can compact. Calls from subagents are refused.
- If you interrupt the turn, the queued compaction is dropped, because you have stepped in.
- If a new turn starts before compaction runs, compaction is skipped and a toast says so. It is
  not retried, because by then the note is likely out of date.
- Reloading the mod drops a queued compaction.
- Background work such as running agents keeps the session busy, which delays compaction until
  it finishes.

## Install

This is an early-access Claude Code mod (function hooks). The plugin API may change between
releases.

Install it from this repository's marketplace (Claude Code 2.1.275 or later):

```
/plugin install self-compact --marketplace iwalton3/cl-compact-helper
```

Or clone this repository to `~/.claude/mods/self-compact/` and start a new session. To try it
for a single session, run `claude --plugin-dir /path/to/cl-compact-helper` instead.

To check it type-checks: Claude Code writes the API's type declarations to
`.claude-plugin/types/` when it loads the mod, and that folder is not committed. After the first
load, run `npx tsc --noEmit -p .`. `claude plugin validate .` checks the manifest and the hooks
module.

## Telling Claude when to use it

The tools describe themselves, but Claude uses them better with a policy. Here is the one this mod
was written with. Adapt the numbers to your window size and put it in your `CLAUDE.md`:

```markdown
## Compacting at natural breaks

Where the `self-compact` mod's tools are loaded (`mcp__self-compact__context_usage`,
`…__compact`), compact at a **task switch** rather than waiting for auto-compaction.

- **A gradient, not a threshold.** At each switch, weigh how full the context is against whether
  what's loaded serves the next task. Around 40% full, about to start another task: compact. Below
  that: compact if the next task doesn't need what's loaded, otherwise keep going. Mid-task at any
  size: finish the task and compact at the next switch. Auto-compaction is the backstop.
- **Not a switch:** a discussion or planning round that is still going. There the context *is*
  the work.
- **Write state to disk first.** The note points at files; it doesn't replace them.
- **The note:** what was done, what's next, which files hold the state. Set `resume: true` only
  when the next step is already decided and needs nobody; otherwise leave it false and say why
  you stopped.
```

## License

MIT. See [LICENSE](LICENSE).
