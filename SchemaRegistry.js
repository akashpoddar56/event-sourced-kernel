/**
 * SchemaRegistry
 * 
 * Centralized registry for all event type definitions across every domain.
 * EventStore.append() calls SchemaRegistry.validate() before any DB write.
 * 
 * This eliminates:
 *   - scattered string literals like 'OUTCOME_RECORDED'
 *   - silent typo bugs on event type names
 *   - undocumented payload shapes
 * 
 * Usage:
 *   SchemaRegistry.define('recommendation', 'STATUS_CHANGE', {
 *     version: '1.0',
 *     requiredFields: ['from', 'to', 'changedBy']
 *   });
 * 
 *   SchemaRegistry.validate('recommendation', 'STATUS_CHANGE', payload); // throws on invalid
 */
class SchemaRegistry {
  constructor() {
    // Map of "domain::eventType" => definition
    this._registry = new Map();
  }

  /**
   * Register an event type definition.
   * 
   * @param {string} domain        e.g. 'recommendation', 'career', 'finance'
   * @param {string} eventType     e.g. 'STATUS_CHANGE'
   * @param {Object} definition
   * @param {string} definition.version         e.g. '1.0'
   * @param {string[]} definition.requiredFields Fields that must be present in payload
   * @param {string} [definition.description]   Human-readable description
   */
  define(domain, eventType, definition) {
    const key = `${domain}::${eventType}`;
    if (this._registry.has(key)) {
      throw new Error(`SchemaRegistry: event type "${key}" is already registered. Use redefine() to override.`);
    }
    this._registry.set(key, {
      domain,
      eventType,
      version: definition.version || '1.0',
      requiredFields: definition.requiredFields || [],
      description: definition.description || ''
    });
    return this;
  }

  /**
   * Override an existing definition (e.g. during schema migration).
   */
  redefine(domain, eventType, definition) {
    const key = `${domain}::${eventType}`;
    this._registry.delete(key);
    return this.define(domain, eventType, definition);
  }

  /**
   * Returns the definition for an event type, or null if not found.
   */
  get(domain, eventType) {
    return this._registry.get(`${domain}::${eventType}`) || null;
  }

  /**
   * Validates a payload against its registered schema.
   * Throws a descriptive error if:
   *   - The event type is not registered
   *   - Any required fields are missing from the payload
   * 
   * @param {string} domain
   * @param {string} eventType
   * @param {Object} payload
   * @throws {Error}
   */
  validate(domain, eventType, payload) {
    const definition = this.get(domain, eventType);
    if (!definition) {
      throw new Error(
        `SchemaRegistry: unknown event type "${domain}::${eventType}". ` +
        `Register it with SchemaRegistry.define() before use.`
      );
    }

    const missing = definition.requiredFields.filter(
      field => payload === null || payload === undefined || !(field in payload)
    );

    if (missing.length > 0) {
      throw new Error(
        `SchemaRegistry: payload for "${domain}::${eventType}" is missing required fields: [${missing.join(', ')}]. ` +
        `Received: ${JSON.stringify(payload)}`
      );
    }

    return definition; // Returns definition so callers can access version info
  }

  /**
   * Lists all registered event types, optionally filtered by domain.
   */
  list(domain = null) {
    const all = Array.from(this._registry.values());
    return domain ? all.filter(d => d.domain === domain) : all;
  }
}

// Export a singleton
const registry = new SchemaRegistry();
module.exports = registry;
