/**
 * Galaxy events table (#207).
 *
 * galaxy_events records on-chain random events (pirate raids, resource surges)
 * emitted by the galaxy-map contract (#206/#207).
 */
exports.up = (pgm) => {
  pgm.createTable('galaxy_events', {
    id: { type: 'BIGSERIAL', primaryKey: true },
    event_type: { type: 'VARCHAR(32)', notNull: true },
    system_id: { type: 'INTEGER', notNull: true },
    affected_player: { type: 'VARCHAR(56)' },
    magnitude: { type: 'INTEGER', notNull: true, default: 0 },
    ledger_sequence: { type: 'BIGINT', notNull: true },
    created_at: { type: 'TIMESTAMP', notNull: true, default: pgm.func('NOW()') },
  });

  pgm.createIndex('galaxy_events', ['event_type'], { name: 'idx_galaxy_events_type' });
  pgm.createIndex('galaxy_events', ['system_id'], { name: 'idx_galaxy_events_system' });
  pgm.createIndex('galaxy_events', ['ledger_sequence'], { name: 'idx_galaxy_events_ledger' });
};

exports.down = (pgm) => {
  pgm.dropTable('galaxy_events');
};
