// Standalone client implementation of the C# snapshot contract.
// Loaded as a classic script so a double-clicked file works without a local server.
function compareSnapshots({ inventoryCsv, ticketsCsv }) {
  function read(text, source, columns) {
    if (!text || !text.trim()) throw new Error(source + ' is empty. Include a header.');
    const rows = new Map();
    const tickets = new Map();
    let hasHeader = false;
    let count = 0;
    const lines = text.split(/\r\n?|\n/);

    for (const [index, line] of lines.entries()) {
      if (!line.trim()) continue;
      const where = source + ' line ' + (index + 1);
      const values = line.split(',').map(field => {
        const s = field.trim();
        return s.length >= 2 && s.startsWith('"') && s.endsWith('"') ? s.slice(1, -1).trim() : s;
      });
      if (values.length !== columns.length) throw new Error(where + ': expected ' + columns.length + ' fields.');
      if (!hasHeader) {
        if (values.join(',').toUpperCase() !== columns.join(',').toUpperCase())
          throw new Error(where + ': expected ' + columns.join(',') + '.');
        hasHeader = true;
        continue;
      }
      if (++count > 2000) throw new Error(source + ': maximum 2000 data rows.');
      values.forEach((value, i) => {
        if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,39}$/.test(value)) {
          throw new Error(where + ': invalid ' + columns[i] + '. Use 1–40 ASCII letters, digits, hyphens or underscores, starting with a letter or digit.');
        }
      });
      const ids = values.map(id => id.toUpperCase());
      const ownerId = ids.pop();
      const deviceId = ids.pop();
      const ticketId = ids.pop() ?? null;
      if (ticketId) {
        if (tickets.has(ticketId) && tickets.get(ticketId) !== deviceId)
          throw new Error(where + ': a ticket ID refers to two devices.');
        tickets.set(ticketId, deviceId);
      }
      if (!rows.has(deviceId)) rows.set(deviceId, []);
      rows.get(deviceId).push({ line: index + 1, deviceId, ownerId, ticketId });
    }
    return rows;
  }

  const left = read(inventoryCsv, 'Inventory', ['deviceId', 'ownerId']);
  const right = read(ticketsCsv, 'Tickets', ['ticketId', 'deviceId', 'ownerId']);
  const ids = new Set([...left.keys(), ...right.keys()]);
  const devices = [...ids].sort().map(deviceId => {
    const inventory = left.get(deviceId) || [];
    const tickets = right.get(deviceId) || [];
    let status;
    if (inventory.length > 1 || tickets.length > 1) status = 'duplicate';
    else if (!inventory.length) status = 'missingInventory';
    else if (!tickets.length) status = 'missingTicket';
    else if (inventory[0].ownerId !== tickets[0].ownerId) status = 'ownerMismatch';
    else status = 'matched';
    return { deviceId, status, inventory, tickets };
  });
  const matched = devices.filter(d => d.status === 'matched').length;
  return { totalDevices: ids.size, matched, flagged: ids.size - matched, devices };
}

if (typeof module === 'object' && module.exports) module.exports = compareSnapshots;
