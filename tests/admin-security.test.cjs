const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');
const ts = require('typescript');

function compileTypeScript(relativePath, context) {
  const source = fs.readFileSync(path.join(__dirname, '..', relativePath), 'utf8');
  const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
  const moduleExports = {};
  vm.runInNewContext(compiled, { exports: moduleExports, ...context }, { filename: path.basename(relativePath) });
  return moduleExports;
}

test('admin credentials are scrypt-verified and session cookies are signed and expire', () => {
  const salt = crypto.randomBytes(16);
  const passwordHash = crypto.scryptSync('fixture-password', salt, 64).toString('hex');
  const config = { username: 'organizer', passwordSalt: salt.toString('hex'), passwordHash, sessionSecret: crypto.randomBytes(32).toString('hex') };
  const auth = compileTypeScript('lib/admin/auth.ts', {
    require: id => id === 'next/headers' ? { cookies: async () => ({ get: () => undefined }) } : id === 'server-only' ? {} : require(id),
    process: { env: {} },
    Buffer,
  });
  assert.equal(auth.verifyAdminCredentials('organizer', 'fixture-password', config), true);
  assert.equal(auth.verifyAdminCredentials('organizer', 'wrong-password', config), false);
  assert.equal(auth.verifyAdminCredentials('another-user', 'fixture-password', config), false);
  const token = auth.createAdminSession('organizer', 1_000, config);
  assert.equal(auth.verifyAdminSession(token, 1_001, config), true);
  assert.equal(auth.verifyAdminSession(token, 1_000 + 8 * 60 * 60, config), false);
  assert.equal(auth.verifyAdminSession(`${token}tampered`, 1_001, config), false);
});

test('admin writer maps verified fields to sheet headers and makes retry idempotent', async () => {
  const privateKey = 'mock-private-key';
  const env = {
    GOOGLE_SERVICE_ACCOUNT_EMAIL: 'writer@example.test',
    GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY: privateKey,
    GOOGLE_SHEETS_SPREADSHEET_ID: 'campaign-sheet-test',
  };
  const header = ['target_name','contribution_id','member_id','verification_status','team_name','timestamp','member_name','team_id','target_id','contribution_type','value','extra_note'];
  const storedRows = [header];
  const writes = [];
  let authRequests = 0;
  const mockFetch = async (url, options = {}) => {
    const address = String(url);
    if (options.method === 'POST') {
      const body = JSON.parse(options.body);
      writes.push(body.values[0]);
      storedRows.push(body.values[0]);
      return { ok: true, status: 200, json: async () => ({}) };
    }
    return { ok: true, status: 200, json: async () => ({ values: storedRows }) };
  };
  const writer = compileTypeScript('lib/campaign/google-sheets-write.ts', {
    require: id => id === 'server-only' ? {} : id === 'google-auth-library' ? { GoogleAuth: class { constructor(options) { this.options = options; authRequests += 1; } async getAccessToken() { return 'temporary-mock-token'; } } } : require(id), process: { env }, fetch: mockFetch, AbortSignal,
  });
  const contribution = {
    contributionId: 'C-ADMIN-test-uuid', memberId: 'M-1', memberName: 'Local Test Member', teamId: 'T01', teamName: 'Avengers',
    targetId: 'OGV', targetName: 'OGV Approvals', contributionType: 'ogv_approval', value: 2, timestamp: '2026-12-05T10:00:00.000Z',
  };
  assert.deepEqual(JSON.parse(JSON.stringify(await writer.appendVerifiedContribution(contribution))), { duplicate: false });
  assert.deepEqual(JSON.parse(JSON.stringify(await writer.appendVerifiedContribution(contribution))), { duplicate: true });
  assert.equal(writes.length, 1);
  assert.equal(writes[0][header.indexOf('verification_status')], 'VERIFIED');
  assert.equal(writes[0][header.indexOf('member_id')], 'M-1');
  assert.equal(writes[0][header.indexOf('value')], 2);
  assert.equal(writes[0][header.indexOf('extra_note')], '');
  assert.equal(authRequests, 1);
});

test('admin writer rejects a Contributions sheet with missing required headers', async () => {
  const env = { GOOGLE_SERVICE_ACCOUNT_EMAIL:'writer@example.test', GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY:'mock-key', GOOGLE_SHEETS_SPREADSHEET_ID:'sheet-id' };
  const mockFetch = async () => ({ ok:true, status:200, json:async()=>({values:[['contribution_id','value']]}) });
  const writer = compileTypeScript('lib/campaign/google-sheets-write.ts', { require:id=>id==='server-only'?{}:id==='google-auth-library'?{GoogleAuth:class{async getAccessToken(){return 'mock';}}}:require(id), process:{env}, fetch:mockFetch, AbortSignal });
  await assert.rejects(writer.appendVerifiedContribution({ contributionId:'C1',memberId:'M1',memberName:'Name',teamId:'T01',teamName:'Avengers',targetId:'OGV',targetName:'OGV',contributionType:'ogv_approval',value:1,timestamp:'2026-12-05T00:00:00.000Z' }), /missing headers/);
});

test('admin API blocks anonymous writes and derives contributor attribution from campaign data', async () => {
  let authorized = false;
  let saved = null;
  const campaign = {
    status: 'online',
    members: [
      { id:'M-1', name:'Allocated Person', teamId:'T01', teamName:'Avengers', portfolio:'OGV', isLeader:false },
      { id:'leader:T01', name:'Leader', teamId:'T01', teamName:'Avengers', portfolio:'', isLeader:true },
    ],
    targets: [{ id:'OGV', name:'OGV Approvals', type:'ogv_approval', unit:'approvals', status:'UNSTABLE' }],
  };
  const api = compileTypeScript('app/api/admin/contributions/route.ts', {
    URL,
    require: id => {
      if (id === 'next/server') return { NextResponse: { json: (body, options = {}) => ({ body, status: options.status || 200, headers: options.headers || {} }) } };
      if (id.endsWith('/lib/admin/auth')) return { hasAdminSession: async () => authorized };
      if (id.endsWith('/lib/campaign/google-sheets')) return { getCampaignData: async () => campaign };
      if (id.endsWith('/lib/campaign/google-sheets-write')) return { appendVerifiedContribution: async input => { saved = input; return { duplicate: false }; } };
      return require(id);
    },
  });
  const payload = { memberId:'M-1', targetId:'OGV', value:2, submissionId:'12345678-1234-1234-1234-123456789abc', memberName:'forged', teamId:'forged' };
  const makeRequest = () => new Request('http://localhost/api/admin/contributions', { method:'POST', headers:{ origin:'http://localhost', 'content-type':'application/json' }, body:JSON.stringify(payload) });
  const blocked = await api.POST(makeRequest());
  assert.equal(blocked.status, 401);
  assert.equal(saved, null);
  authorized = true;
  const roster = await api.GET();
  assert.deepEqual(roster.body.members.map(member => member.id), ['M-1', 'leader:T01']);
  const accepted = await api.POST(makeRequest());
  assert.equal(accepted.status, 201);
  assert.equal(saved.memberName, 'Allocated Person');
  assert.equal(saved.teamId, 'T01');
  assert.equal(saved.teamName, 'Avengers');
  assert.equal(saved.contributionType, 'ogv_approval');
  const leaderPayload = { ...payload, memberId:'leader:T01', submissionId:'22345678-1234-1234-1234-123456789abc' };
  const leaderRequest = new Request('http://localhost/api/admin/contributions', { method:'POST', headers:{ origin:'http://localhost', 'content-type':'application/json' }, body:JSON.stringify(leaderPayload) });
  const leaderAccepted = await api.POST(leaderRequest);
  assert.equal(leaderAccepted.status, 201);
  assert.equal(saved.memberId, 'leader:T01');
  assert.equal(saved.memberName, 'Leader');
  assert.equal(saved.teamId, 'T01');
});
