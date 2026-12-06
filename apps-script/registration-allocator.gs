/**
 * DOOMSDAY registration allocator. Bind this project to the PRIVATE Google
 * Form response workbook. Set DASHBOARD_SPREADSHEET_ID in Script Properties.
 * Form Responses, member details, Portfolios and allocation logs remain in
 * the private workbook. Contributions are entered through the authenticated
 * website organizer console. Team leader/team photo URLs live in the public
 * Teams tab and may be filled in when those images are ready.
 */
const PRIVATE_SHEETS = {
  members: 'Members', portfolios: 'Portfolios', log: 'Allocation Log',
  responses: 'Form Responses'
};
const PUBLIC_TEAM_HEADERS = ['team_id','team_name','leader_name','leader_portfolio','team_status','created_at','commander','active','leader_photo_url','team_photo_url'];
const PRIVATE_MEMBER_HEADERS = ['source_response_id','member_id','full_name','portfolio','team_id','team_name','profile_photo_reference','photo_consent','registration_timestamp','allocation_status','allocation_timestamp','error_detail'];
const PUBLIC_MEMBER_HEADERS = ['member_id','full_name','portfolio','team_id','team_name','profile_photo_url','photo_consent','registration_timestamp','allocation_status','allocation_timestamp','member_name','active'];
const LOG_HEADERS = ['allocation_id','member_id','member_name','portfolio','assigned_team','allocation_method','allocation_timestamp','previous_team','new_team','reason'];

function onOpen() {
  SpreadsheetApp.getUi().createMenu('DOOMSDAY Organizers')
    .addItem('Reassign participant…', 'organizerReassignMember')
    .addItem('Retry allocation lock timeouts', 'retryLockTimeouts')
    .addItem('Retry eligible manual-review registrations', 'repairMissingFullNames')
    .addToUi();
}

function setupRegistrationSheets() {
  const privateBook = SpreadsheetApp.getActiveSpreadsheet();
  ensureHeaders_(privateBook, PRIVATE_SHEETS.members, PRIVATE_MEMBER_HEADERS);
  ensureHeaders_(privateBook, PRIVATE_SHEETS.portfolios, ['portfolio','active']);
  ensureHeaders_(privateBook, PRIVATE_SHEETS.log, LOG_HEADERS);
  ensureFormResponsesTab_(privateBook);
  const dashboard = dashboardBook_();
  const teams = ensureHeaders_(dashboard, 'Teams', PUBLIC_TEAM_HEADERS);
  seedTeams_(teams);
  ensureHeaders_(dashboard, 'Members', PUBLIC_MEMBER_HEADERS);
  ensureHeaders_(dashboard, 'Registration Status', ['metric','value','updated_at']);
  syncPublic_();
}

function ensureFormResponsesTab_(privateBook) {
  const exactIgnoringCase = privateBook.getSheets().find(sheet => sheet.getName().toLowerCase() === PRIVATE_SHEETS.responses.toLowerCase());
  if (exactIgnoringCase) {
    if (exactIgnoringCase.getName() !== PRIVATE_SHEETS.responses) exactIgnoringCase.setName(PRIVATE_SHEETS.responses);
    return;
  }
  const candidates = privateBook.getSheets().filter(sheet => /^Form Responses \d+$/i.test(sheet.getName()));
  if (candidates.length === 1) {
    candidates[0].setName(PRIVATE_SHEETS.responses);
    return;
  }
  const existing = privateBook.getSheets().map(sheet => sheet.getName()).join(', ');
  if (candidates.length > 1) {
    throw new Error('Several Form Responses tabs were found (' + candidates.map(sheet => sheet.getName()).join(', ') + '). Rename the tab linked to this form to "Form Responses", then run setup again. Script is currently bound to: ' + privateBook.getName());
  }
  throw new Error('No Form Responses tab found. In the Form, open Responses → Link to Sheets and select this private workbook. Then run setup again. Current workbook: ' + privateBook.getName() + '. Tabs found: ' + existing);
}

/** Run once after setup; Google requires an editor to authorize this trigger. */
function installFormSubmitTrigger() {
  const book = SpreadsheetApp.getActiveSpreadsheet();
  ScriptApp.getProjectTriggers().filter(t => t.getHandlerFunction() === 'onFormSubmit').forEach(t => ScriptApp.deleteTrigger(t));
  const trigger = ScriptApp.newTrigger('onFormSubmit').forSpreadsheet(book).onFormSubmit().create();
  const message = 'Registration trigger installed. Submit a NEW response through the linked Google Form to test allocation.';
  console.log(message + ' Trigger ID: ' + trigger.getUniqueId());
  book.toast(message, 'DOOMSDAY Registration', 8);
  return trigger.getUniqueId();
}

function onFormSubmit(e) {
  if (!e || !e.range) throw new Error('Install this as a spreadsheet on-form-submit trigger.');
  const book = SpreadsheetApp.getActiveSpreadsheet();
  const responseSheet = e.range.getSheet();
  if (normalizeLabel_(responseSheet.getName()) !== normalizeLabel_(PRIVATE_SHEETS.responses)) return;
  const responseId = responseSheet.getSheetId() + ':' + e.range.getRow();
  const values = e.namedValues || {};
  const fullName = answer_(values, 'Full name').trim();
  const portfolio = answer_(values, 'Portfolio').trim();
  const photoRef = answer_(values, 'Profile photo').trim();
  const consent = answer_(values, 'Photo display consent').trim().toLowerCase() === 'yes';
  const timestamp = new Date();
  const registry = ensureHeaders_(book, PRIVATE_SHEETS.members, PRIVATE_MEMBER_HEADERS);
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(25000)) {
    PropertiesService.getScriptProperties().setProperty('LOCK_TIMEOUT_' + responseId, JSON.stringify({ sheetId: responseSheet.getSheetId(), row: e.range.getRow(), namedValues: values }));
    console.error('Allocation lock timed out; original Form response retained and queued for organizer retry:', responseId);
    return;
  }
  PropertiesService.getScriptProperties().deleteProperty('LOCK_TIMEOUT_' + responseId);
  try {
    const existing = rowsAsObjects_(registry, PRIVATE_MEMBER_HEADERS);
    if (existing.some(row => row.source_response_id === responseId)) return;
    const memberId = 'M-' + responseId.replace(/[^0-9:]/g, '');
    upsertPrivate_(registry, responseId, { member_id: memberId, full_name: fullName, portfolio, profile_photo_reference: photoRef, photo_consent: consent ? 'YES' : 'NO', registration_timestamp: timestamp, allocation_status: 'PENDING', error_detail: '' });
    if (!fullName || !portfolio) {
      upsertPrivate_(registry, responseId, { member_id: memberId, full_name: fullName, portfolio, profile_photo_reference: photoRef, photo_consent: consent ? 'YES' : 'NO', registration_timestamp: timestamp, allocation_status: 'MANUAL_REVIEW', error_detail: !fullName ? 'Missing full name.' : 'Missing portfolio.' });
      syncPublic_(); return;
    }
    const allowed = rowsAsObjects_(ensureHeaders_(book, PRIVATE_SHEETS.portfolios, ['portfolio','active']), ['portfolio','active'])
      .filter(row => isActive_(row.active)).map(row => row.portfolio.toLowerCase());
    if (!allowed.includes(portfolio.toLowerCase())) {
      upsertPrivate_(registry, responseId, { member_id: memberId, full_name: fullName, portfolio, profile_photo_reference: photoRef, photo_consent: consent ? 'YES' : 'NO', registration_timestamp: timestamp, allocation_status: 'MANUAL_REVIEW', error_detail: 'Portfolio is not on the approved Portfolios list.' });
      syncPublic_(); return;
    }
    if (existing.some(row => row.full_name.toLowerCase() === fullName.toLowerCase() && row.portfolio.toLowerCase() === portfolio.toLowerCase())) {
      upsertPrivate_(registry, responseId, { member_id: memberId, full_name: fullName, portfolio, profile_photo_reference: photoRef, photo_consent: consent ? 'YES' : 'NO', registration_timestamp: timestamp, allocation_status: 'MANUAL_REVIEW', error_detail: 'Possible duplicate name and portfolio; organizer review required.' });
      syncPublic_(); return;
    }
    const teams = activeTeams_();
    if (teams.length !== 4) throw new Error('Exactly four active teams are required before allocation.');
    const allocated = existing.filter(row => row.allocation_status === 'ALLOCATED');
    const selected = chooseTeam(teams, allocated, portfolio, Math.random);
    const allocationTime = new Date();
    let photoUrl = '';
    if (consent && photoRef) {
      try { photoUrl = publishIndividualPhoto_(photoRef); } catch (err) { console.warn('Consented profile photo unavailable; using avatar fallback.', err); }
    }
    upsertPrivate_(registry, responseId, { member_id: memberId, full_name: fullName, portfolio, team_id: selected.team_id, team_name: selected.team_name, profile_photo_reference: photoRef, photo_consent: consent ? 'YES' : 'NO', registration_timestamp: timestamp, allocation_status: 'ALLOCATED', allocation_timestamp: allocationTime, error_detail: '' });
    appendLog_(book, { allocation_id: Utilities.getUuid(), member_id: memberId, member_name: fullName, portfolio, assigned_team: selected.team_name, allocation_method: 'AUTOMATIC_' + selected.method, allocation_timestamp: allocationTime, previous_team: '', new_team: selected.team_name, reason: 'Portfolio diversity, then team size balancing.' });
    syncPublic_();
  } catch (err) {
    upsertPrivate_(registry, responseId, { member_id: 'M-' + responseId.replace(/[^0-9:]/g, ''), full_name: fullName, portfolio, profile_photo_reference: photoRef, photo_consent: consent ? 'YES' : 'NO', registration_timestamp: timestamp, allocation_status: 'ERROR', error_detail: String(err && err.message || err).slice(0, 400) });
    syncPublic_();
    throw err;
  } finally { lock.releaseLock(); }
}

function retryLockTimeouts() {
  const properties = PropertiesService.getScriptProperties();
  const queued = properties.getProperties();
  const book = SpreadsheetApp.getActiveSpreadsheet();
  let retried = 0;
  Object.keys(queued).filter(key => key.indexOf('LOCK_TIMEOUT_') === 0).forEach(key => {
    const item = JSON.parse(queued[key]);
    const sheet = book.getSheets().find(candidate => candidate.getSheetId() === Number(item.sheetId));
    if (!sheet || item.row < 2) return;
    onFormSubmit({ range: { getSheet: () => sheet, getRow: () => Number(item.row) }, namedValues: item.namedValues });
    if (!properties.getProperty(key)) retried += 1;
  });
  SpreadsheetApp.getUi().alert('Retried ' + retried + ' queued registration(s). Check private Members for any ERROR or MANUAL_REVIEW status.');
}

/** Recover submissions whose question title differed only by capitalization. */
function repairMissingFullNames() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(25000)) throw new Error('Allocation lock timeout. Try again after current processing finishes.');
  let repaired = 0;
  let stillMissing = 0;
  let needsReview = 0;
  try {
    const book = SpreadsheetApp.getActiveSpreadsheet();
    const registry = book.getSheetByName(PRIVATE_SHEETS.members);
    const members = rowsAsObjects_(registry, PRIVATE_MEMBER_HEADERS);
    const teamList = activeTeams_();
    if (teamList.length !== 4) throw new Error('Exactly four active teams are required before repairing allocations.');
    const allowed = rowsAsObjects_(book.getSheetByName(PRIVATE_SHEETS.portfolios), ['portfolio','active'])
      .filter(row => isActive_(row.active)).map(row => row.portfolio.toLowerCase());
    members.filter(member => member.allocation_status === 'MANUAL_REVIEW' && isRepairableReview_(member.error_detail)).forEach(member => {
      const parts = member.source_response_id.split(':');
      const responseSheet = book.getSheets().find(sheet => sheet.getSheetId() === Number(parts[0]));
      const responseRow = Number(parts[1]);
      if (!responseSheet || !responseRow || responseRow < 2) { stillMissing += 1; return; }
      const width = responseSheet.getLastColumn();
      const headers = responseSheet.getRange(1, 1, 1, width).getDisplayValues()[0];
      const values = responseSheet.getRange(responseRow, 1, 1, width).getDisplayValues()[0];
      const namedValues = {};
      headers.forEach((header, index) => { if (header) namedValues[header] = [values[index] || '']; });
      const fullName = answer_(namedValues, 'Full name').trim();
      const portfolio = member.portfolio || answer_(namedValues, 'Portfolio').trim();
      if (!fullName) { stillMissing += 1; return; }
      if (!portfolio || !allowed.includes(portfolio.toLowerCase())) {
        upsertPrivate_(registry, member.source_response_id, { full_name: fullName, allocation_status: 'MANUAL_REVIEW', error_detail: 'Portfolio is missing or is not on the approved Portfolios list.' });
        needsReview += 1; return;
      }
      const possibleDuplicate = rowsAsObjects_(registry, PRIVATE_MEMBER_HEADERS).some(other => other.source_response_id !== member.source_response_id && other.full_name.toLowerCase() === fullName.toLowerCase() && other.portfolio.toLowerCase() === portfolio.toLowerCase());
      if (possibleDuplicate) {
        upsertPrivate_(registry, member.source_response_id, { full_name: fullName, allocation_status: 'MANUAL_REVIEW', error_detail: 'Possible duplicate name and portfolio; organizer review required.' });
        needsReview += 1; return;
      }
      const currentAllocated = rowsAsObjects_(registry, PRIVATE_MEMBER_HEADERS).filter(row => row.allocation_status === 'ALLOCATED');
      const selected = chooseTeam(teamList, currentAllocated, portfolio, Math.random);
      const allocationTime = new Date();
      upsertPrivate_(registry, member.source_response_id, { full_name: fullName, portfolio, team_id: selected.team_id, team_name: selected.team_name, allocation_status: 'ALLOCATED', allocation_timestamp: allocationTime, error_detail: '' });
      appendLog_(book, { allocation_id: Utilities.getUuid(), member_id: member.member_id, member_name: fullName, portfolio, assigned_team: selected.team_name, allocation_method: 'AUTOMATIC_' + selected.method, allocation_timestamp: allocationTime, previous_team: '', new_team: selected.team_name, reason: 'Recovered missing form name; portfolio diversity then team size balancing.' });
      repaired += 1;
    });
    syncPublic_();
  } finally { lock.releaseLock(); }
  SpreadsheetApp.getActiveSpreadsheet().toast('Allocated: ' + repaired + ' · Still missing: ' + stillMissing + ' · Needs review: ' + needsReview, 'Registration recovery', 10);
}

function isRepairableReview_(detail) {
  return /missing full name|missing portfolio|not on the approved portfolios list/i.test(String(detail || ''));
}

/** Pure decision function; random is injectable for deterministic tests. */
function chooseTeam(teams, members, portfolio, random) {
  const p = String(portfolio).trim().toLowerCase();
  const counts = teams.map(team => members.filter(m => m.team_id === team.team_id).length);
  const portfolioCounts = teams.map(team => members.filter(m => m.team_id === team.team_id && String(m.portfolio).trim().toLowerCase() === p).length + (String(team.leader_portfolio || '').trim().toLowerCase() === p ? 1 : 0));
  const eligible = teams.map((team, i) => ({ team, size: counts[i], samePortfolio: portfolioCounts[i] })).filter(item => item.samePortfolio === 0);
  if (eligible.length) {
    const minSize = Math.min.apply(null, eligible.map(item => item.size));
    return pickRandom_(eligible.filter(item => item.size === minSize).map(item => item.team), random, 'DIVERSITY');
  }
  const minPortfolio = Math.min.apply(null, portfolioCounts);
  const candidate = teams.map((team, i) => ({ team, size: counts[i], samePortfolio: portfolioCounts[i] })).filter(item => item.samePortfolio === minPortfolio);
  const minSize = Math.min.apply(null, candidate.map(item => item.size));
  return pickRandom_(candidate.filter(item => item.size === minSize).map(item => item.team), random, 'PORTFOLIO_BALANCE');
}
function pickRandom_(teams, random, method) { const team = teams[Math.floor((random || Math.random)() * teams.length)]; return Object.assign({}, team, { method }); }

function organizerReassignMember() {
  const ui = SpreadsheetApp.getUi();
  const memberPrompt = ui.prompt('Reassign participant', 'Enter Member ID from the private Members sheet:', ui.ButtonSet.OK_CANCEL);
  if (memberPrompt.getSelectedButton() !== ui.Button.OK) return;
  const teamPrompt = ui.prompt('New team', 'Enter the destination Team ID (T01–T04):', ui.ButtonSet.OK_CANCEL);
  if (teamPrompt.getSelectedButton() !== ui.Button.OK) return;
  const reasonPrompt = ui.prompt('Reason', 'Enter a short organizer reason for the allocation log:', ui.ButtonSet.OK_CANCEL);
  if (reasonPrompt.getSelectedButton() !== ui.Button.OK || !reasonPrompt.getResponseText().trim()) return;
  reassignMember_(memberPrompt.getResponseText().trim(), teamPrompt.getResponseText().trim(), reasonPrompt.getResponseText().trim());
  ui.alert('Participant reassigned and logged.');
}

function reassignMember_(memberId, newTeamId, reason) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(25000)) throw new Error('Allocation lock timeout. Try again.');
  try {
    const book = SpreadsheetApp.getActiveSpreadsheet();
    const sheet = book.getSheetByName(PRIVATE_SHEETS.members);
    const rows = rowsAsObjects_(sheet, PRIVATE_MEMBER_HEADERS);
    const member = rows.find(row => row.member_id === memberId);
    if (!member || member.allocation_status !== 'ALLOCATED') throw new Error('Allocated member not found.');
    const team = activeTeams_().find(item => item.team_id === newTeamId);
    if (!team) throw new Error('Destination team is not active.');
    const previous = member.team_name;
    if (member.team_id === newTeamId) throw new Error('Participant is already assigned to that team.');
    upsertPrivate_(sheet, member.source_response_id, { team_id: team.team_id, team_name: team.team_name, allocation_timestamp: new Date() });
    appendLog_(book, { allocation_id: Utilities.getUuid(), member_id: member.member_id, member_name: member.full_name, portfolio: member.portfolio, assigned_team: team.team_name, allocation_method: 'MANUAL', allocation_timestamp: new Date(), previous_team: previous, new_team: team.team_name, reason });
    syncPublic_();
  } finally { lock.releaseLock(); }
}

function syncPublic_() {
  const privateBook = SpreadsheetApp.getActiveSpreadsheet();
  const members = rowsAsObjects_(privateBook.getSheetByName(PRIVATE_SHEETS.members), PRIVATE_MEMBER_HEADERS);
  const dashboard = dashboardBook_();
  const publicMembers = ensureHeaders_(dashboard, 'Members', PUBLIC_MEMBER_HEADERS);
  const headers = headerMap_(publicMembers);
  const publicRows = rowsAsObjects_(publicMembers, PUBLIC_MEMBER_HEADERS);
  // A public REMOVED marker is a tombstone: do not republish deleted profiles
  // from the private registration workbook during the next roster sync.
  const removedIds = new Set(publicRows.filter(row => row.allocation_status === 'REMOVED').map(row => row.member_id));
  const eligible = members.filter(row => row.allocation_status === 'ALLOCATED' && !removedIds.has(row.member_id));
  const photos = new Map(eligible.map(row => [row.member_id, row.photo_consent === 'YES' && row.profile_photo_reference ? safePublishedPhotoUrl_(row.profile_photo_reference) : '']));
  // Upsert allocated registrations without clearing pre-existing campaign records.
  eligible.forEach(member => {
    const row = new Array(publicMembers.getLastColumn()).fill('');
    const values = { member_id:member.member_id, full_name:member.full_name, portfolio:member.portfolio, team_id:member.team_id, team_name:member.team_name, profile_photo_url:photos.get(member.member_id) || '', photo_consent:member.photo_consent, registration_timestamp:member.registration_timestamp, allocation_status:'ALLOCATED', allocation_timestamp:member.allocation_timestamp, member_name:member.full_name, active:'TRUE' };
    const old = publicRows.findIndex(item => item.member_id === member.member_id);
    const targetRow = old < 0 ? publicMembers.getLastRow() + 1 : old + 2;
    if (old >= 0) row.splice(0, row.length, ...publicMembers.getRange(targetRow,1,1,publicMembers.getLastColumn()).getValues()[0]);
    Object.keys(values).forEach(key => { if (headers[key]) row[headers[key]-1] = values[key]; });
    publicMembers.getRange(targetRow, 1, 1, row.length).setValues([row]);
  });
  const status = ensureHeaders_(dashboard, 'Registration Status', ['metric','value','updated_at']);
  const excludedRegistrations = members.filter(member => removedIds.has(member.member_id)).length;
  const counts = { total_registered:members.length-excludedRegistrations, successfully_allocated:eligible.length, pending_registrations:members.filter(m=>m.allocation_status==='PENDING').length, registrations_requiring_review:members.filter(m=>m.allocation_status==='MANUAL_REVIEW'||m.allocation_status==='ERROR').length };
  status.clearContents(); status.getRange(1,1,1,3).setValues([['metric','value','updated_at']]);
  status.getRange(2,1,Object.keys(counts).length,3).setValues(Object.keys(counts).map(k=>[k,counts[k],new Date()]));
}

function publishIndividualPhoto_(reference) {
  const id = driveFileId_(reference);
  if (!id) throw new Error('No valid uploaded Drive file reference.');
  const file = DriveApp.getFileById(id);
  file.setSharing(DriveApp.Access.ANYONE, DriveApp.Permission.VIEW);
  return 'https://drive.google.com/thumbnail?id=' + encodeURIComponent(id) + '&sz=w400';
}
function safePublishedPhotoUrl_(reference) { try { return publishIndividualPhoto_(reference); } catch (_) { return ''; } }
function driveFileId_(value) { const match = String(value).match(/[-\w]{25,}/); return match ? match[0] : ''; }
function activeTeams_() {
  const sheet = dashboardBook_().getSheetByName('Teams');
  return rowsAsObjects_(sheet, PUBLIC_TEAM_HEADERS).filter(row => isActive_(row.team_status || row.active)).map(row => ({ team_id:row.team_id, team_name:row.team_name, leader_portfolio:row.leader_portfolio || '' }));
}
function seedTeams_(sheet) {
  const current = rowsAsObjects_(sheet, PUBLIC_TEAM_HEADERS);
  const definitions = [['T01','Avengers'],['T02','X-Men'],['T03','Fantastic Four'],['T04','Thunderbolts*']];
  definitions.forEach(([id,name]) => { if (!current.some(row=>row.team_id===id)) sheet.appendRow([id,name,'','','ACTIVE',new Date(),'', 'TRUE','','']); });
}
function dashboardBook_() {
  const id = PropertiesService.getScriptProperties().getProperty('DASHBOARD_SPREADSHEET_ID');
  if (!id) throw new Error('Set DASHBOARD_SPREADSHEET_ID in Apps Script project properties.');
  return SpreadsheetApp.openById(id);
}
function ensureHeaders_(book, name, wanted) {
  let sheet = book.getSheetByName(name);
  if (!sheet) sheet = book.insertSheet(name);
  const width = Math.max(sheet.getLastColumn(), wanted.length, 1);
  const headers = sheet.getRange(1,1,1,width).getValues()[0].map(v=>String(v||'').trim());
  if (!headers.some(Boolean)) {
    sheet.getRange(1,1,1,wanted.length).setValues([wanted]);
    return sheet;
  }
  let changed = false;
  wanted.forEach(header=>{ if (!headers.some(h=>h.toLowerCase()===header.toLowerCase())) { headers.push(header); changed=true; } });
  if (changed) sheet.getRange(1,1,1,headers.length).setValues([headers]);
  return sheet;
}
function headerMap_(sheet) { return sheet.getRange(1,1,1,sheet.getLastColumn()).getValues()[0].reduce((out,v,i)=>{const key=String(v||'').trim().toLowerCase().replace(/[^a-z0-9]+/g,'_').replace(/^_|_$/g,'');if(key)out[key]=i+1;return out;},{}); }
function rowsAsObjects_(sheet, fallbackHeaders) {
  if (!sheet || sheet.getLastRow()<2) return [];
  const headers = headerMap_(sheet), values=sheet.getRange(2,1,sheet.getLastRow()-1,sheet.getLastColumn()).getValues();
  return values.map(row=>{const out={};Object.keys(headers).forEach(key=>out[key]=String(row[headers[key]-1]??'').trim());return out;}).filter(row=>Object.values(row).some(Boolean));
}
function upsertPrivate_(sheet, sourceId, values) {
  const headers=headerMap_(sheet), rowIndex=rowsAsObjects_(sheet,PRIVATE_MEMBER_HEADERS).findIndex(row=>row.source_response_id===sourceId);
  const targetRow=rowIndex<0?sheet.getLastRow()+1:rowIndex+2;
  if(rowIndex<0)sheet.getRange(targetRow,1,1,sheet.getLastColumn()).clearContent();
  Object.keys(values).forEach(key=>{const col=headers[key];if(col)sheet.getRange(targetRow,col).setValue(values[key]);});
  if(headers.source_response_id)sheet.getRange(targetRow,headers.source_response_id).setValue(sourceId);
}
function appendLog_(book, values) { const sheet=ensureHeaders_(book,PRIVATE_SHEETS.log,LOG_HEADERS), headers=headerMap_(sheet), row=new Array(sheet.getLastColumn()).fill('');Object.keys(values).forEach(key=>{if(headers[key])row[headers[key]-1]=values[key];});sheet.appendRow(row); }
function answer_(namedValues, label) {
  const target = normalizeLabel_(label);
  const key = Object.keys(namedValues || {}).find(candidate => normalizeLabel_(candidate) === target);
  const value = key ? namedValues[key] : undefined;
  return Array.isArray(value) ? String(value[0] || '') : String(value || '');
}
function normalizeLabel_(value) { return String(value || '').trim().toLowerCase().replace(/[^a-z0-9]+/g, ''); }
function isActive_(value) { return !['false','0','no','inactive','archived'].includes(String(value||'').toLowerCase()); }
