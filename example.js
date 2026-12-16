/**
 * Minimal runnable demo: append two events to a "career" aggregate,
 * then read its event log back out.
 *
 *   node example.js
 */
const EventStore = require('./EventStore');
const SchemaRegistry = require('./SchemaRegistry');

SchemaRegistry.define('career', 'APPLICATION_SUBMITTED', {
  version: '1.0',
  requiredFields: ['company', 'role']
});

SchemaRegistry.define('career', 'APPLICATION_STATUS_CHANGED', {
  version: '1.0',
  requiredFields: ['from', 'to']
});

async function main() {
  const aggregateId = 'application_42';

  await EventStore.append({
    domain: 'career',
    aggregateId,
    aggregateType: 'JobApplication',
    eventType: 'APPLICATION_SUBMITTED',
    payload: { company: 'Acme Corp', role: 'Strategy Manager' },
    metadata: { actor: 'demo-user', source: 'example.js' }
  });

  await EventStore.append({
    domain: 'career',
    aggregateId,
    aggregateType: 'JobApplication',
    eventType: 'APPLICATION_STATUS_CHANGED',
    payload: { from: 'submitted', to: 'interview_scheduled' },
    metadata: { actor: 'demo-user', source: 'example.js' }
  });

  const events = await EventStore.getEvents(aggregateId, 'career');
  console.log(`Event log for ${aggregateId}:`);
  console.log(JSON.stringify(events, null, 2));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
