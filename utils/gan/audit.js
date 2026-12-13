'use strict';
// Audit log: every helper action, owner decision and legal disclosure is written here, and never removed.
function createAudit(store) {
  return {
    async record(entry) {
      return store.append('audit', { ...entry, at: new Date().toISOString() });
    },
    list: () => store.readAll('audit')
  };
}

module.exports = { createAudit };
