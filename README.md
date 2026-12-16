# event-sourced-kernel

A small, dependency-light event-sourcing kernel for Node.js. Extracted from a
personal multi-domain application where it enforces one rule across every
feature: **nothing writes to the database except through `EventStore.append()`.**

## Why

Most apps let any route handler run arbitrary SQL. That's fast to write and
fast to make inconsistent — two code paths drift, one forgets a field, and
nobody can say *why* a row has a given value six months later.

This kernel inverts that: every state change is an immutable, append-only
event. Current state is a projection of the event log, not a thing you mutate
directly. That buys you, for free:

- **Full audit trail** — every change has an actor, a source, a timestamp, and (if you want) a correlation/causation chain back to the event that caused it.
- **Replayability** — rebuild any projection from scratch by replaying the log.
- **Schema safety** — `SchemaRegistry` validates every event's payload shape before it's allowed to be written, so a typo'd field name fails loud at write time, not three queries downstream.
- **Multi-domain isolation without duplication** — `DomainRegistry` lets `career`, `finance`, etc. share one `EventStore` implementation while each owns its own storage (different SQLite file, table, or aggregate key, if you want).

## How it's organized

| File | Responsibility |
|---|---|
| `EventStore.js` | The only path to a write. Appends an event, assigns it the next version for its aggregate, runs it through schema validation, inserts it transactionally, then fires subscribers. |
| `SchemaRegistry.js` | Per-domain, per-event-type payload contracts (`requiredFields`, a version tag). `EventStore` calls this before every write. |
| `DomainRegistry.js` | Maps a domain name to *where* its events live — db path, table, aggregate id column — so `EventStore` never hardcodes storage. |

## Quick start

```bash
npm install
npm run demo
```

`example.js` registers two event types on a `career` domain, appends two
events to a `JobApplication` aggregate, then reads the event log back:

```js
const EventStore = require('./EventStore');

await EventStore.append({
  domain: 'career',
  aggregateId: 'application_42',
  aggregateType: 'JobApplication',
  eventType: 'APPLICATION_SUBMITTED',
  payload: { company: 'Acme Corp', role: 'Strategy Manager' },
  metadata: { actor: 'demo-user', source: 'example.js' }
});

const events = await EventStore.getEvents('application_42', 'career');
```

## Subscribing to events (projections)

```js
EventStore.subscribe('APPLICATION_SUBMITTED', async (db, event) => {
  // build/update a read-model projection here, in the same transaction
});

// Or subscribe by pattern:
EventStore.subscribe(/^APPLICATION_/, async (db, event) => { /* ... */ });
```

Subscribers run inside the same transaction as the write — if a subscriber
throws, the whole append rolls back. This is what keeps projections
consistent with the log instead of eventually-consistent background jobs.

## Adding a domain

```js
DomainRegistry.register('inventory', {
  dbPath: './data/inventory.db',
  table: 'domain_events',
  aggregateColumn: 'aggregate_id'
});
```

Every domain can point at its own SQLite file, or share one — `EventStore`
doesn't care, it just asks `DomainRegistry` for the descriptor.

## What this is not

This is a kernel, not a framework. There's no HTTP layer, no ORM, no CLI. It's
the smallest piece that enforces "writes only through events" — built this
way because that constraint is the part worth getting right, and the part
most apps skip until it's expensive to retrofit.

## License

MIT
