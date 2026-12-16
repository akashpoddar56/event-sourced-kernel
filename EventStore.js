const sqlite3 = require('sqlite3').verbose();
const crypto = require('crypto');
const path = require('path');
const SchemaRegistry = require('./SchemaRegistry');
const DomainRegistry = require('./DomainRegistry');

const DOMAIN_EVENTS_DDL = `
  CREATE TABLE IF NOT EXISTS domain_events (
    event_id TEXT PRIMARY KEY,
    domain TEXT NOT NULL,
    aggregate_id TEXT NOT NULL,
    aggregate_type TEXT NOT NULL,
    aggregate_version INTEGER NOT NULL,
    event_type TEXT NOT NULL,
    payload_json TEXT NOT NULL,
    schema_version TEXT,
    event_version TEXT,
    actor TEXT DEFAULT 'SYSTEM',
    source TEXT DEFAULT 'API',
    correlation_id TEXT,
    causation_id TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )
`;

const DOMAIN_EVENTS_COLS = [
  'event_id', 'domain', 'aggregate_id', 'aggregate_type', 'aggregate_version',
  'event_type', 'payload_json', 'schema_version', 'event_version',
  'actor', 'source', 'correlation_id', 'causation_id', 'created_at'
];

class EventStore {
  static _ensuredTables = new Set();

  static _openDb(dbPath) {
    const fs = require('fs');
    const dir = path.dirname(dbPath);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    return new sqlite3.Database(dbPath);
  }

  static _ensureDomainEventsTable(db) {
    return new Promise((resolve, reject) => {
      db.exec(DOMAIN_EVENTS_DDL, (err) => {
        if (err) reject(err);
        else resolve();
      });
    });
  }

  static append({ domain = 'recommendation', aggregateId, aggregateType, eventType, payload, metadata = {}, db: externalDb = null }) {
    const descriptor = DomainRegistry.resolve(domain);
    const isLegacy = (descriptor.table === 'recommendation_events');

    const schemaDef = SchemaRegistry.validate(domain, eventType, payload);

    const ownDb = !externalDb;
    const db = externalDb || this._openDb(descriptor.dbPath);

    return new Promise((resolve, reject) => {
      const done = (err, result) => {
        if (ownDb) db.close();
        if (err) reject(err);
        else resolve(result);
      };

      db.serialize(() => {
        if (!isLegacy && !EventStore._ensuredTables.has(descriptor.dbPath)) {
          db.exec(DOMAIN_EVENTS_DDL, (err) => {
            if (err) return done(err);
            EventStore._ensuredTables.add(descriptor.dbPath);
            this._doAppend(db, descriptor, isLegacy, aggregateId, aggregateType, domain, eventType, payload, metadata, schemaDef, ownDb, done);
          });
        } else {
          this._doAppend(db, descriptor, isLegacy, aggregateId, aggregateType, domain, eventType, payload, metadata, schemaDef, ownDb, done);
        }
      });
    });
  }

  static _doAppend(db, descriptor, isLegacy, aggregateId, aggregateType, domain, eventType, payload, metadata, schemaDef, ownDb, done) {
    const aggCol = descriptor.aggregateColumn;

    const executeAppend = () => {
      const versionSql = isLegacy
        ? `SELECT COALESCE(MAX(aggregate_version), 0) + 1 AS next_version FROM ${descriptor.table} WHERE ${aggCol} = ?`
        : `SELECT COALESCE(MAX(aggregate_version), 0) + 1 AS next_version FROM ${descriptor.table} WHERE aggregate_id = ?`;

      db.get(versionSql, [aggregateId], (err, row) => {
        if (err) return ownDb ? db.run('ROLLBACK', () => done(err)) : done(err);

        const eventId    = `evt_${crypto.randomBytes(8).toString('hex')}`;
        const now        = new Date().toISOString();
        const nextVersion = row.next_version;

        const event = {
          event_id:          eventId,
          aggregate_version: nextVersion,
          created_at:        now,
          event_type:        eventType,
          payload,
          payload_json:      JSON.stringify(payload),
          schema_version:    schemaDef.version,
          event_version:     metadata.eventVersion   || '1.0',
          actor:             metadata.actor          || 'SYSTEM',
          source:            metadata.source         || 'API',
          correlation_id:    metadata.correlationId  || null,
          causation_id:      metadata.causationId    || null
        };

        const insert = isLegacy
          ? this._buildLegacyInsert(db, descriptor, event, aggregateId, metadata)
          : this._buildDomainInsert(db, descriptor, event, aggregateId, aggregateType, domain);

        insert.then(() => {
          const handlers = [...(EventStore.subscribers.get(eventType) || [])];
          if (EventStore.regexSubscribers) {
            for (const { pattern, handler } of EventStore.regexSubscribers) {
              if (pattern.test(eventType)) {
                handlers.push(handler);
              }
            }
          }
          (async () => {
            for (const handler of handlers) {
              await handler(db, event);
            }
          })()
            .then(() => {
              if (ownDb) db.run('COMMIT', (err) => done(err, event));
              else done(null, event);
            })
            .catch((projErr) => {
              if (ownDb) db.run('ROLLBACK', () => done(projErr));
              else done(projErr);
            });
        }).catch((err) => {
          if (ownDb) db.run('ROLLBACK', () => done(err));
          else done(err);
        });
      });
    };

    if (ownDb) {
      db.run('BEGIN IMMEDIATE', (err) => {
        if (err) return done(err);
        executeAppend();
      });
    } else {
      executeAppend();
    }
  }

  static _buildLegacyInsert(db, descriptor, event, aggregateId, metadata) {
    return new Promise((resolve, reject) => {
      // Identity is written onto the shared event object, not a local copy, so the
      // subscribers invoked at _doAppend() receive the same aggregate identity that
      // was persisted. Column contract below is unchanged.
      const evt = Object.assign(event, {
        recommendation_id: aggregateId,
        request_id:     metadata.requestId     || null,
        client_version: metadata.clientVersion || null
      });

      db.run(`
        INSERT INTO ${descriptor.table} (
          event_id, recommendation_id, aggregate_version, created_at,
          event_type, actor, source, payload_json, schema_version, event_version,
          correlation_id, causation_id, request_id, client_version
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `, [
        evt.event_id, evt.recommendation_id, evt.aggregate_version, evt.created_at,
        evt.event_type, evt.actor, evt.source, evt.payload_json,
        evt.schema_version, evt.event_version,
        evt.correlation_id, evt.causation_id, evt.request_id, evt.client_version
      ], (err) => {
        if (err) reject(err);
        else resolve();
      });
    });
  }

  static _buildDomainInsert(db, descriptor, event, aggregateId, aggregateType, domain) {
    return new Promise((resolve, reject) => {
      // Same identity contract as the legacy path: subscribers must be able to read
      // the aggregate and domain the row was written under. Column contract unchanged.
      event.aggregate_id = aggregateId;
      event.domain       = domain;

      const vals = [
        event.event_id, domain, aggregateId, aggregateType,
        event.aggregate_version, event.event_type, event.payload_json,
        event.schema_version, event.event_version,
        event.actor, event.source, event.correlation_id, event.causation_id,
        event.created_at
      ];

      const placeholders = DOMAIN_EVENTS_COLS.map(() => '?').join(', ');

      db.run(`
        INSERT INTO ${descriptor.table} (${DOMAIN_EVENTS_COLS.join(', ')})
        VALUES (${placeholders})
      `, vals, (err) => {
        if (err) reject(err);
        else resolve();
      });
    });
  }

  static getEvents(aggregateId, domain = 'recommendation') {
    const descriptor = DomainRegistry.resolve(domain);
    const db = this._openDb(descriptor.dbPath);
    const aggCol = descriptor.aggregateColumn;

    return new Promise((resolve, reject) => {
      db.all(`
        SELECT * FROM ${descriptor.table}
        WHERE ${aggCol} = ?
        ORDER BY aggregate_version ASC, event_id ASC
      `, [aggregateId], (err, rows) => {
        db.close();
        if (err) return reject(err);
        resolve(rows.map(r => ({ ...r, payload: JSON.parse(r.payload_json) })));
      });
    });
  }

  static getAllEvents(domain) {
    const descriptor = domain ? DomainRegistry.resolve(domain) : null;

    if (descriptor) {
      return this._getAllFromDescriptor(descriptor);
    }

    return Promise.all([
      this._getAllFromDescriptor(DomainRegistry.resolve('recommendation')),
      this._getAllFromDescriptor(DomainRegistry.resolve('default'))
    ]).then(([legacy, canonical]) => {
      return [...legacy, ...canonical].sort((a, b) => {
        if (a.created_at !== b.created_at) return a.created_at < b.created_at ? -1 : 1;
        if (a.aggregate_version !== b.aggregate_version) return a.aggregate_version - b.aggregate_version;
        return a.event_id < b.event_id ? -1 : 1;
      });
    });
  }

  static _getAllFromDescriptor(descriptor) {
    const db = this._openDb(descriptor.dbPath);
    return new Promise((resolve, reject) => {
      db.all(`
        SELECT * FROM ${descriptor.table}
        ORDER BY created_at ASC, aggregate_version ASC, event_id ASC
      `, [], (err, rows) => {
        db.close();
        if (err) return reject(err);
        resolve(rows.map(r => ({ ...r, payload: JSON.parse(r.payload_json) })));
      });
    });
  }
}

EventStore.subscribers = new Map();
EventStore.regexSubscribers = [];

EventStore.subscribe = function(eventType, handler) {
  if (eventType instanceof RegExp) {
    this.regexSubscribers.push({ pattern: eventType, handler });
    return;
  }

  if (!this.subscribers.has(eventType)) {
    this.subscribers.set(eventType, []);
  }
  
  const currentSubscribers = this.subscribers.get(eventType);
  
  // Prevent duplicate registration by tracking subscriber identity (handler.name or ID)
  // If a handler is anonymous, fallback to checking exact function reference
  if (handler.name && handler.name !== '') {
    if (currentSubscribers.some(h => h.name === handler.name)) {
      return; // Already registered by name
    }
  } else {
    if (currentSubscribers.includes(handler)) {
      return; // Exact reference match
    }
  }
  
  currentSubscribers.push(handler);
};

module.exports = EventStore;
