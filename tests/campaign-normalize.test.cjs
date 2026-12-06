const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

const source = fs.readFileSync(path.join(__dirname, '..', 'lib', 'campaign', 'normalize.ts'), 'utf8');
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
const moduleExports = {};
vm.runInNewContext(compiled, {
  exports: moduleExports,
  require: id => id === '../../app/campaign-config' ? { INCURSION_CONFIG: { timeZone: 'Asia/Kolkata' } } : require(id),
}, { filename: 'normalize.js' });
const normalize = moduleExports.normalizeCampaignData;

const baseTables = {
  Campaign: [['campaign_name','campaign_status','start_date','end_date','countdown_target','incursion_level'], ['Test Campaign','ACTIVE','','','','']],
  Targets: [['target_id','target_name','target_type','target_value','unit','active'], ['OGV','OGV Approvals','OGV','5','approvals','TRUE']],
  Teams: [['team_id','team_name','leader_name','leader_portfolio','team_status','leader_photo_url','team_photo_url'], ['T01','Avengers','Leader One','PM','ACTIVE','https://example.com/leader.jpg','https://example.com/team.jpg']],
  Members: [['member_id','full_name','portfolio','team_id','team_name','profile_photo_url','photo_consent','allocation_status','active'],
    ['M1','Allocated Participant','OGV','T01','Avengers','https://example.com/photo.jpg','YES','ALLOCATED','TRUE'],
    ['M2','Pending Participant','PM','T01','Avengers','https://example.com/private.jpg','YES','PENDING','TRUE'],
    ['M3','No Consent Participant','MKT','T01','Avengers','https://example.com/no-consent.jpg','NO','ALLOCATED','TRUE']],
  Contributions: [['contribution_id','verification_status','value','member_id','team_id','contribution_type','target_id','timestamp'],
    ['C1','VERIFIED','2','M1','T01','OGV approval','OGV','2026-12-04T12:00:00Z'],
    ['C2','PENDING','100','M1','T01','OGV approval','OGV','2026-12-04T12:00:00Z']],
  Missions: [],
  'Registration Status': [['metric','value','updated_at'], ['total_registered','3',''], ['successfully_allocated','2',''], ['pending_registrations','1',''], ['registrations_requiring_review','0','']],
};

test('dashboard normalization shows allocated roster, consent-safe images and verified points only', () => {
  const result = normalize(baseTables, 60, new Date('2026-12-04T00:00:00Z'));
  assert.equal(result.status, 'online');
  assert.deepEqual(JSON.parse(JSON.stringify(result.members.map(m => [m.name, m.isLeader]))), [
    ['Leader One', true], ['Allocated Participant', false], ['No Consent Participant', false],
  ]);
  assert.equal(result.members.find(m => m.id === 'M1').photoUrl, 'https://example.com/photo.jpg');
  assert.equal(result.members.find(m => m.id === 'M3').photoUrl, '');
  assert.equal(result.members.find(m => m.id === 'leader:T01').photoUrl, 'https://example.com/leader.jpg');
  assert.equal(result.teams[0].photoUrl, 'https://example.com/team.jpg');
  assert.equal(result.teams[0].logoUrl, '/team-logos/avengers-seeklogo.png');
  assert.equal(result.members.some(m => m.id === 'M2'), false);
  assert.equal(result.verifiedContributionCount, 1);
  assert.equal(result.individualRankings[0].points, 200);
  assert.equal(result.individualRankings[0].photoUrl, 'https://example.com/photo.jpg');
  assert.deepEqual(JSON.parse(JSON.stringify(result.registrationStats)), { total: 3, allocated: 2, pending: 1, review: 0 });
});

test('team leader contributions earn individual and team score and use leader profile photo', () => {
  const tables = { ...baseTables, Contributions: [...baseTables.Contributions, ['C3','VERIFIED','1','leader:T01','T01','OGV approval','OGV','2026-12-04T13:00:00Z']] };
  const result = normalize(tables, 60, new Date('2026-12-04T00:00:00Z'));
  const leader = result.individualRankings.find(member => member.memberId === 'leader:T01');
  assert.ok(leader);
  assert.equal(leader.memberName, 'Leader One');
  assert.equal(leader.points, 100);
  assert.equal(leader.photoUrl, 'https://example.com/leader.jpg');
  assert.equal(result.teamRankings[0].points, 300);
});

test('empty roster and absent registration tab remain empty rather than fabricating dashboard values', () => {
  const empty = { ...baseTables, Members: baseTables.Members.slice(0, 1), Teams: baseTables.Teams.slice(0, 1), Contributions: baseTables.Contributions.slice(0, 1) };
  delete empty['Registration Status'];
  const result = normalize(empty, 60, new Date('2026-12-04T00:00:00Z'));
  assert.equal(result.teams.length, 0);
  assert.equal(result.members.length, 0);
  assert.equal(result.verifiedContributionCount, 0);
  assert.equal(result.individualRankings.length, 0);
  assert.equal(result.registrationStats, null);
});
