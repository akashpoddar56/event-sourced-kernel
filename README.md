# event-sourced-kernel

## What this is, in plain English

Most apps store data like a whiteboard: you write a value, and later you erase
it and write a new one. The old value is just gone.

This project stores data like a **bank statement** instead: every change is a
new line, added to the bottom, and nothing above it is ever erased. Your
current balance isn't "a number" — it's the running total of every deposit
and withdrawal you've ever made. You can always scroll back and see exactly
how you got to today's number.

That's "event sourcing" — the fact of *what changed* is the permanent record.
Current state is just the result of replaying all those facts in order.

**"Kernel"** means this is the small, central piece everything else is built
on top of — like the engine of a car, not one specific feature of it. Every
part of a bigger app (tracking job applications, tracking expenses, whatever)
is required to make its changes through this one piece, instead of each
feature quietly editing the database its own way.

## Why that's worth doing

- **Nothing is ever silently lost.** Every change is kept, forever, with who made it and when.
- **You can answer "how did this happen?" months later**, because the full history is sitting right there — not just the final answer.
- **Mistakes don't corrupt the data.** A typo'd field or missing value gets rejected *before* it's written, not discovered later as a bug.
- **New features don't each reinvent "how do I save this."** They all go through the same, already-tested door.

## What's actually in this repo

| File | What it does, in one sentence |
|---|---|
| `EventStore.js` | The one door every change has to go through. |
| `SchemaRegistry.js` | The bouncer at that door — checks a change has everything it's supposed to before letting it in. |
| `DomainRegistry.js` | The map that says which "notebook" (database file/table) each type of data writes into. |
| `example.js` | A tiny runnable story: a job application gets submitted, then its status changes — showing both events recorded. |

## Seeing it work (optional — you don't need to do this to understand it)

If you have Node.js installed:

```bash
git clone https://github.com/akashpoddar56/event-sourced-kernel.git
cd event-sourced-kernel
npm install
npm run demo
```

This prints out a fake job application ("submitted" → "interview scheduled")
as two separate, timestamped entries — proving nothing got overwritten, only
added to.

## Where this came from

Pulled out of a personal project where this exact pattern runs underneath
several different areas (finance tracking, job-search tracking, etc.) — all
sharing this one core instead of each having its own database logic.

## License

MIT
