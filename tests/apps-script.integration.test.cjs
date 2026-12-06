const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

class MockSheet {
  constructor(name, id, rows = []) { this.name = name; this.id = id; this.rows = rows.map(row => [...row]); }
  getName() { return this.name; }
  setName(name) { this.name = name; this.book.sheets.delete(this.name); this.book.sheets.set(name, this); }
  getSheetId() { return this.id; }
  getLastRow() { for (let i = this.rows.length - 1; i >= 0; i--) if (this.rows[i]?.some(value => value !== '' && value !== null && value !== undefined)) return i + 1; return 0; }
  getLastColumn() { return Math.max(0, ...(this.rows.slice(0, this.getLastRow()).map(row => row.reduce((last, value, i) => value !== '' && value !== null && value !== undefined ? i + 1 : last, 0)))); }
  getRange(row, col, numRows = 1, numCols = 1) {
    const sheet = this;
    return {
      getSheet: () => sheet,
      getRow: () => row,
      getValues: () => Array.from({ length: numRows }, (_, r) => Array.from({ length: numCols }, (_, c) => sheet.rows[row + r - 1]?.[col + c - 1] ?? '')),
      getDisplayValues: () => Array.from({ length: numRows }, (_, r) => Array.from({ length: numCols }, (_, c) => String(sheet.rows[row + r - 1]?.[col + c - 1] ?? ''))),
      setValues: values => values.forEach((valuesRow, r) => valuesRow.forEach((value, c) => sheet.setCell_(row + r, col + c, value))),
      setValue: value => sheet.setCell_(row, col, value),
      clearContent: () => { for (let c = 0; c < numCols; c++) sheet.setCell_(row, col + c, ''); },
    };
  }
  setCell_(row, col, value) { while (this.rows.length < row) this.rows.push([]); while (this.rows[row - 1].length < col) this.rows[row - 1].push(''); this.rows[row - 1][col - 1] = value; }
  appendRow(row) { this.rows.push([...row]); }
  clearContents() { this.rows = []; }
}

class MockBook {
  constructor(name, sheets) { this.name = name; this.sheets = new Map(); this.nextId = 100; sheets.forEach(sheet => this.addSheet(sheet)); }
  addSheet(sheet) { sheet.book = this; this.sheets.set(sheet.getName(), sheet); return sheet; }
  getName() { return this.name; }
  getSheetByName(name) { return this.sheets.get(name) || null; }
  getSheets() { return [...this.sheets.values()]; }
  insertSheet(name) { return this.addSheet(new MockSheet(name, this.nextId++)); }
  toast(message) { this.lastToast = message; }
}

function makeHarness({ lockAvailable = true } = {}) {
  const responses = new MockSheet('Form Responses', 77, [["Timestamp", "Full Name", "Portfolio", "Profile photo", "Photo display consent"]]);
  const privateBook = new MockBook('Private Operations', [responses, new MockSheet('Portfolios', 78, [['portfolio','active'], ['PM','TRUE'], ['OGV','TRUE'], ['MKT','TRUE']])]);
  const dashboard = new MockBook('Public Campaign', [new MockSheet('Teams', 1, [['team_id','team_name','leader_name','leader_portfolio','team_status','created_at','commander','active']])]);
  const properties = new Map([['DASHBOARD_SPREADSHEET_ID', 'public-id']]);
  const sharedFiles = [];
  const installedTriggers = [];
  const lock = { tryLock: () => true, releaseLock() {} };
  const context = {
    console,
    Math: Object.assign(Object.create(Math), { random: () => 0 }),
    SpreadsheetApp: { getActiveSpreadsheet: () => privateBook, openById: id => { assert.equal(id, 'public-id'); return dashboard; }, getUi: () => ({ alert() {} }), ButtonSet: { OK_CANCEL: 1 } },
    LockService: { getScriptLock: () => lock },
    PropertiesService: { getScriptProperties: () => ({ getProperty: key => properties.get(key) || null, setProperty: (key, value) => properties.set(key, value), deleteProperty: key => properties.delete(key), getProperties: () => Object.fromEntries(properties) }) },
    Utilities: { getUuid: () => `uuid-${Math.random()}` },
    DriveApp: { Access: { ANYONE: 'ANYONE' }, Permission: { VIEW: 'VIEW' }, getFileById: id => ({ setSharing: (access, permission) => sharedFiles.push({ id, access, permission }) }) },
    ScriptApp: {
      getProjectTriggers: () => installedTriggers,
      newTrigger: handler => ({
        forSpreadsheet: book => { assert.equal(book, privateBook); return { onFormSubmit: () => ({ create: () => { const id = `trigger-local-${installedTriggers.length+1}`; const trigger = { handler, getHandlerFunction: () => handler, getUniqueId: () => id }; installedTriggers.push(trigger); return trigger; } }) }; },
      }),
    },
  };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'apps-script', 'registration-allocator.gs'), 'utf8'), context, { filename: 'registration-allocator.gs' });
  context.setupRegistrationSheets();
  lock.tryLock = () => lockAvailable;
  return { context, privateBook, dashboard, responses, properties, sharedFiles, installedTriggers, setLockAvailable: value => { lock.tryLock = () => value; } };
}

function submit(h, row, namedValues, responseValues = []) {
  h.responses.appendRow(responseValues);
  const range = h.responses.getRange(row, 1);
  h.context.onFormSubmit({ range, namedValues });
}

function objectRows(sheet) {
  const headers = sheet.rows[0];
  return sheet.rows.slice(1).filter(row => row.some(Boolean)).map(row => Object.fromEntries(headers.map((header, index) => [header, row[index] ?? ''])));
}

const answer = (name, portfolio, photo = '', consent = 'No') => ({ 'Full name': [name], Portfolio: [portfolio], 'Profile photo': [photo], 'Photo display consent': [consent] });
const driveUrl = 'https://drive.google.com/open?id=abcdefghijklmnopqrstuvwxyz123456';

test('form submission allocates once, publishes only allocated members and counts registrations', () => {
  const h = makeHarness();
  const values = answer('Participant One', 'PM');
  submit(h, 2, values, ['2026-12-05 10:00:00', 'Participant One', 'PM', '', 'No']);
  submit(h, 2, values, ['2026-12-05 10:00:00', 'Participant One', 'PM', '', 'No']);
  const privateMembers = objectRows(h.privateBook.getSheetByName('Members'));
  const publicMembers = objectRows(h.dashboard.getSheetByName('Members'));
  assert.equal(privateMembers.length, 1);
  assert.equal(privateMembers[0].allocation_status, 'ALLOCATED');
  assert.equal(publicMembers.length, 1);
  assert.equal(publicMembers[0].full_name, 'Participant One');
  assert.equal(publicMembers[0].profile_photo_url, '');
  assert.deepEqual(JSON.parse(JSON.stringify(objectRows(h.dashboard.getSheetByName('Registration Status')).map(r => [r.metric, r.value]))), [
    ['total_registered', 1], ['successfully_allocated', 1], ['pending_registrations', 0], ['registrations_requiring_review', 0],
  ]);
});

test('portfolio diversity, overflow, and team size balancing allocate only new participants', () => {
  const h = makeHarness();
  const portfolios = ['PM', 'OGV', 'MKT', 'PM'];
  portfolios.forEach((portfolio, i) => submit(h, i + 2, answer(`Participant ${i+1}`, portfolio), ['', `Participant ${i+1}`, portfolio, '', 'No']));
  const members = objectRows(h.privateBook.getSheetByName('Members'));
  assert.equal(new Set(members.slice(0, 3).map(row => row.team_id)).size, 3);
  const originalAssignments = members.slice(0, 3).map(row => row.team_id);
  submit(h, 6, answer('Participant 5', 'PM'), ['', 'Participant 5', 'PM', '', 'No']);
  assert.deepEqual(members.slice(0, 3).map(row => row.team_id), originalAssignments);
  const updated = objectRows(h.privateBook.getSheetByName('Members'));
  assert.equal(updated.length, 5);
  assert.equal(updated[4].allocation_status, 'ALLOCATED');
});

test('four repeated portfolios fill all four teams before fifth member is balanced', () => {
  const h = makeHarness();
  for (let i = 0; i < 4; i++) submit(h, i + 2, answer(`Repeat ${i + 1}`, 'PM'), ['', `Repeat ${i + 1}`, 'PM', '', 'No']);
  const firstFour = objectRows(h.privateBook.getSheetByName('Members'));
  assert.equal(new Set(firstFour.map(row => row.team_id)).size, 4);
  const assignments = firstFour.map(row => row.team_id);
  submit(h, 6, answer('Repeat 5', 'PM'), ['', 'Repeat 5', 'PM', '', 'No']);
  const allFive = objectRows(h.privateBook.getSheetByName('Members'));
  assert.equal(allFive.length, 5);
  assert.deepEqual(allFive.slice(0, 4).map(row => row.team_id), assignments);
  assert.ok(allFive[4].team_id);
});

test('trigger installer registers a spreadsheet form-submit trigger', () => {
  const h = makeHarness();
  assert.equal(h.context.installFormSubmitTrigger(), 'trigger-local-1');
  assert.deepEqual(h.installedTriggers.map(trigger => trigger.handler), ['onFormSubmit']);
});

test('invalid portfolio and missing photo are review-safe and do not leak into public roster', () => {
  const h = makeHarness();
  submit(h, 2, answer('Participant One', 'UNKNOWN'), ['', 'Participant One', 'UNKNOWN', '', 'No']);
  submit(h, 3, answer('Participant Two', 'OGV', '', 'Yes'), ['', 'Participant Two', 'OGV', '', 'Yes']);
  const privateRows = objectRows(h.privateBook.getSheetByName('Members'));
  assert.equal(privateRows[0].allocation_status, 'MANUAL_REVIEW');
  assert.equal(privateRows[1].allocation_status, 'ALLOCATED');
  assert.equal(objectRows(h.dashboard.getSheetByName('Members')).length, 1);
  assert.equal(h.sharedFiles.length, 0);
});

test('consented photos share only the individual file and publish its URL', () => {
  const h = makeHarness();
  submit(h, 2, answer('Photo Participant', 'PM', driveUrl, 'Yes'), ['', 'Photo Participant', 'PM', driveUrl, 'Yes']);
  const publicMember = objectRows(h.dashboard.getSheetByName('Members'))[0];
  assert.match(publicMember.profile_photo_url, /drive\.google\.com\/thumbnail/);
  assert.ok(h.sharedFiles.length >= 1);
  assert.ok(h.sharedFiles.every(item => item.id === 'abcdefghijklmnopqrstuvwxyz123456' && item.access === 'ANYONE' && item.permission === 'VIEW'));
});

test('manual reassignment logs old and new team without changing other allocations', () => {
  const h = makeHarness();
  submit(h, 2, answer('Participant One', 'PM'), ['', 'Participant One', 'PM', '', 'No']);
  submit(h, 3, answer('Participant Two', 'OGV'), ['', 'Participant Two', 'OGV', '', 'No']);
  const before = objectRows(h.privateBook.getSheetByName('Members'));
  const firstId = before[0].member_id;
  const secondTeam = before[1].team_id;
  const destination = ['T01', 'T02', 'T03', 'T04'].find(teamId => teamId !== before[0].team_id && teamId !== secondTeam);
  const untouched = before[1].team_id;
  h.context.reassignMember_(firstId, destination, 'Local integration test');
  const after = objectRows(h.privateBook.getSheetByName('Members'));
  assert.equal(after[0].team_id, destination);
  assert.equal(after[1].team_id, untouched);
  const log = objectRows(h.privateBook.getSheetByName('Allocation Log'));
  assert.equal(log.at(-1).previous_team, before[0].team_name);
  assert.equal(log.at(-1).new_team, after[0].team_name);
});

test('lock timeout queues the original submission for retry, then allocates idempotently', () => {
  const h = makeHarness({ lockAvailable: false });
  submit(h, 2, answer('Participant One', 'PM'), ['', 'Participant One', 'PM', '', 'No']);
  assert.equal(objectRows(h.privateBook.getSheetByName('Members')).length, 0);
  assert.equal(h.properties.size, 2); // dashboard ID plus one queued retry
  h.setLockAvailable(true);
  h.context.retryLockTimeouts();
  assert.equal(objectRows(h.privateBook.getSheetByName('Members')).length, 1);
  assert.equal(objectRows(h.dashboard.getSheetByName('Members')).length, 1);
  assert.equal(h.properties.size, 1);
});

test('existing missing-name and invalid-portfolio reviews are repairable from response rows', () => {
  const h = makeHarness();
  // The trigger key differs from the source response header, reproducing the capitalization/title mismatch.
  submit(h, 2, { Name: ['Recovered Name'], Portfolio: ['PM'], 'Photo display consent': ['No'] }, ['', 'Recovered Name', 'PM', '', 'No']);
  const row = objectRows(h.privateBook.getSheetByName('Members'))[0];
  assert.equal(row.allocation_status, 'MANUAL_REVIEW');
  assert.match(row.error_detail, /missing full name/i);
  h.context.repairMissingFullNames();
  assert.equal(objectRows(h.privateBook.getSheetByName('Members'))[0].allocation_status, 'ALLOCATED');
});
