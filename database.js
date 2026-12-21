const RobocepData = (() => {
  const initial = catalog => catalog.map((r, i) => ({ ...r, id: r.id || 'resource-' + String(i + 1).padStart(3, '0') }));
  const literal = value => value === null || value === undefined || value === '' ? 'NULL' : "'" + String(value).replace(/'/g, "''") + "'";
  const resourceSQL = resources => resources.map(r =>
    'INSERT INTO robocep.resources (id, area, category, group_name, name) VALUES (' +
    [r.id, r.area, r.category, r.group, r.name].map(literal).join(', ') +
    ') ON CONFLICT (id) DO UPDATE SET area=EXCLUDED.area, category=EXCLUDED.category, group_name=EXCLUDED.group_name, name=EXCLUDED.name;'
  ).join('\n');
  const dataSQL = state => {
    const ids = new Set(state.resources.map(r => r.id));
    const statements = ['BEGIN;', resourceSQL(state.resources)];
    for (const r of state.requests) {
      const fields = [r.id, ids.has(r.resourceId) ? r.resourceId : null, r.resourceName, r.area, r.requester, r.team, r.email];
      const values = fields.map(literal).concat([String(r.quantity), literal(r.purpose), literal(r.start), literal(r.end), literal(r.status), literal(r.createdAt), literal(r.reviewedAt)]);
      statements.push('INSERT INTO robocep.requests (id, resource_id, resource_name, area, requester, team, email, quantity, purpose, starts_at, ends_at, status, created_at, reviewed_at) VALUES (' +
        values.join(', ') + ') ON CONFLICT (id) DO UPDATE SET resource_id=EXCLUDED.resource_id, resource_name=EXCLUDED.resource_name, area=EXCLUDED.area, requester=EXCLUDED.requester, team=EXCLUDED.team, email=EXCLUDED.email, quantity=EXCLUDED.quantity, purpose=EXCLUDED.purpose, starts_at=EXCLUDED.starts_at, ends_at=EXCLUDED.ends_at, status=EXCLUDED.status, created_at=EXCLUDED.created_at, reviewed_at=EXCLUDED.reviewed_at;');
    }
    for (const id of state.deleted || []) statements.push('DELETE FROM robocep.resources WHERE id=' + literal(id) + ';');
    return statements.concat('COMMIT;').join('\n') + '\n';
  };
  return { initial, resourceSQL, dataSQL };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = RobocepData;
