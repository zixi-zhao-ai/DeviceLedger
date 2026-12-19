'use strict';

const byId = id => document.getElementById(id);
const useApi = ['127.0.0.1', 'localhost'].includes(location.hostname) && location.port === '5186';
byId('mode').textContent = useApi ? 'Local ASP.NET Core API' : 'In-browser demo';
const statusInfo = {
  matched: ['Matched', 'Both sources point to the same owner.'],
  duplicate: ['Duplicate', 'Multiple rows share this device ID. Confirm the current row before comparing owners.'],
  ownerMismatch: ['Owner mismatch', 'Check the assignment record before changing either owner.'],
  missingTicket: ['Missing ticket', 'Check whether a current assignment ticket was omitted.'],
  missingInventory: ['Missing inventory', 'Verify the device ID and check for an omitted inventory row.']
};
let results;
let filter = 'all';

function element(tag, text, css) {
  const el = document.createElement(tag);
  if (css) el.className = css;
  if (text) el.textContent = text;
  return el;
}

function owners(source) {
  if (!source.length) return '—';
  return source.length > 1 ? source.length + ' rows' : source[0].ownerId;
}

function deviceRow(device) {
  const {deviceId, status, inventory, tickets} = device;
  const [label, action] = statusInfo[status];
  const details = element('details');
  const headline = element('summary', '', 'cols');
  headline.append(
    element('strong', deviceId),
    element('span', owners(inventory), 'mono inventory'),
    element('span', owners(tickets), 'mono tickets'),
    element('span', label, 'badge ' + status)
  );
  const body = element('div', '', 'detail');
  body.append(element('strong', action));
  for (const row of inventory)
    body.append(element('p', 'Inventory line ' + row.line + ' · ' + row.ownerId));
  for (const row of tickets)
    body.append(element('p', 'Tickets line ' + row.line + ' · ' + row.ticketId + ' · ' + row.ownerId));
  details.append(headline, body);
  return details;
}

function render() {
  if (!results) return;
  byId('report').hidden = false;
  byId('export').disabled = !results.totalDevices;
  byId('total').textContent = results.totalDevices;
  byId('matched').textContent = results.matched;
  byId('flagged').textContent = results.flagged;
  const shown = results.devices.filter(d => filter === 'all' || (d.status === 'matched') === (filter === 'matched'));
  byId('status').textContent = 'Showing ' + shown.length + ' of ' + results.totalDevices + ' devices. Expand a row for source lines.';
  const rows = byId('rows');
  rows.replaceChildren();
  if (!shown.length) rows.append(element('p', 'No devices in this view.', 'hint'));
  for (const item of shown) rows.append(deviceRow(item));
  for (const button of document.querySelectorAll('[data-filter]'))
    button.setAttribute('aria-pressed', button.dataset.filter === filter);
}

function clear(message) {
  byId('error').hidden = true;
  byId('report').hidden = true;
  byId('export').disabled = true;
  byId('status').textContent = message;
  results = null;
}

async function compare() {
  const data = { inventoryCsv: byId('inventory').value, ticketsCsv: byId('tickets').value };
  clear('Comparing…');
  const controls = document.querySelectorAll('textarea, #run, #reset');
  for (const control of controls) control.disabled = true;
  try {
    if (new Blob([JSON.stringify(data)]).size > 1048576) throw new Error('Maximum request size is 1 MiB.');
    if (useApi) {
      const response = await fetch('/api/reconcile', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data), signal: AbortSignal.timeout(12000)
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || 'Check your input and try again.');
      results = payload;
    } else {
      results = compareSnapshots(data);
    }
    filter = 'all';
    render();
  } catch (err) {
    clear('Comparison unavailable. Check the source data.');
    byId('error').textContent = err.message;
    byId('error').hidden = false;
  } finally {
    for (const control of controls) control.disabled = false;
  }
}

byId('sources').addEventListener('input', () => clear('Source data changed. Compare snapshots to refresh this queue.'));
byId('sources').addEventListener('submit', event => { event.preventDefault(); compare(); });
byId('reset').addEventListener('click', () => { byId('sources').reset(); compare(); });
for (const button of document.querySelectorAll('[data-filter]')) {
  button.addEventListener('click', () => { filter = button.dataset.filter; render(); });
}

byId('export').addEventListener('click', () => {
  if (!results) return;
  // IDs only contain alphanumerics, hyphens and underscores. Lists use pipes.
  const lines = ['deviceId,status,inventoryOwners,ticketIds,ticketOwners'];
  for (const d of results.devices) {
    lines.push([d.deviceId, d.status, d.inventory.map(x => x.ownerId).join('|'),
      d.tickets.map(x => x.ticketId).join('|'), d.tickets.map(x => x.ownerId).join('|')].join(','));
  }
  const a = element('a');
  a.href = URL.createObjectURL(new Blob([lines.join('\r\n')], { type: 'text/csv;charset=utf-8' }));
  a.download = 'device-review.csv';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
});
compare();
