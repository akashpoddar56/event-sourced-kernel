/**
 * DomainRegistry
 *
 * Maps a logical domain name ("finance", "career", ...) to where its events
 * physically live: which SQLite file, which table, which column identifies
 * the aggregate. EventStore asks this registry "where do I write?" instead
 * of knowing any domain's storage details itself.
 *
 * This is what lets multiple bounded contexts share one event-sourced
 * kernel without EventStore.js growing a branch per domain.
 */
const path = require('path');

const DEFAULT_DB_PATH = path.join(__dirname, 'data', 'app.db');

class DomainRegistry {
  constructor() {
    this._descriptors = new Map();
  }

  register(domain, descriptor) {
    const key = domain.toLowerCase();
    if (this._descriptors.has(key)) {
      throw new Error(`DomainRegistry: domain "${domain}" is already registered.`);
    }
    this._descriptors.set(key, {
      dbPath: descriptor.dbPath,
      table: descriptor.table,
      aggregateColumn: descriptor.aggregateColumn
    });
    return this;
  }

  resolve(domain) {
    const key = (domain || 'default').toLowerCase();
    if (this._descriptors.has(key)) return this._descriptors.get(key);
    if (this._descriptors.has('default')) return this._descriptors.get('default');
    throw new Error(`DomainRegistry: no descriptor for domain "${domain}" and no default registered.`);
  }

  has(domain) {
    return this._descriptors.has(domain.toLowerCase());
  }
}

const registry = new DomainRegistry();

// Example domains, all sharing one SQLite file and one events table.
// A real app typically points each domain at its own dbPath/table instead.
registry.register('default', {
  dbPath: DEFAULT_DB_PATH,
  table: 'domain_events',
  aggregateColumn: 'aggregate_id'
});

registry.register('finance', {
  dbPath: DEFAULT_DB_PATH,
  table: 'domain_events',
  aggregateColumn: 'aggregate_id'
});

registry.register('career', {
  dbPath: DEFAULT_DB_PATH,
  table: 'domain_events',
  aggregateColumn: 'aggregate_id'
});

module.exports = registry;
