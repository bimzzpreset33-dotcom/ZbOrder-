'use strict';
/** Server-side helper for Next.js pages: reads public settings directly from the store (no HTTP self-call). */
async function getSettingsDirect() {
  const nextdb = require('./nextdb');
  return nextdb.getPublicSettings();
}
module.exports = { getSettingsDirect };
