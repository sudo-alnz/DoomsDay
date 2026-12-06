const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'apps-script', 'registration-allocator.gs'), 'utf8');
const context = {};
vm.runInNewContext(source, context, { filename: 'registration-allocator.gs' });
const teams = [
  { team_id: 'T01', team_name: 'Avengers', leader_portfolio: '' },
  { team_id: 'T02', team_name: 'X-Men', leader_portfolio: '' },
  { team_id: 'T03', team_name: 'Fantastic Four', leader_portfolio: '' },
  { team_id: 'T04', team_name: 'Thunderbolts*', leader_portfolio: '' },
];
const alwaysFirst = () => 0;

test('first participant is assigned among the equally suitable teams', () => {
  assert.equal(context.chooseTeam(teams, [], 'Marketing', alwaysFirst).team_id, 'T01');
});

test('different portfolios go to distinct teams while diversity is possible', () => {
  const allocated = [{ team_id:'T01', portfolio:'Marketing' }, { team_id:'T02', portfolio:'Finance' }, { team_id:'T03', portfolio:'Talent' }];
  assert.equal(context.chooseTeam(teams, allocated, 'Outgoing Global Volunteer', alwaysFirst).team_id, 'T04');
});

test('portfolio overflow prefers the fewest matching members, then the smaller team', () => {
  const allocated = [
    {team_id:'T01',portfolio:'M'},{team_id:'T01',portfolio:'M'},
    {team_id:'T02',portfolio:'M'},
    {team_id:'T03',portfolio:'M'},
    {team_id:'T04',portfolio:'M'},{team_id:'T04',portfolio:'X'},
  ];
  assert.equal(context.chooseTeam(teams, allocated, 'M', alwaysFirst).team_id, 'T02');
});

test('team size balancing applies among diversity eligible teams', () => {
  const allocated = [{team_id:'T01',portfolio:'X'},{team_id:'T01',portfolio:'Y'},{team_id:'T02',portfolio:'X'}];
  assert.equal(context.chooseTeam(teams, allocated, 'Z', alwaysFirst).team_id, 'T03');
});

test('random tie breaking can select any tied team and preserves previous allocations', () => {
  const allocated = [{team_id:'T01',portfolio:'X'}];
  const before = JSON.stringify(allocated);
  const picked = context.chooseTeam(teams, allocated, 'Z', () => .99);
  assert.equal(picked.team_id, 'T04');
  assert.equal(JSON.stringify(allocated), before);
});

test('leader portfolio counts toward diversity', () => {
  const withLeader = teams.map((team, index) => ({...team, leader_portfolio:index === 0 ? 'Marketing' : ''}));
  assert.equal(context.chooseTeam(withLeader, [], 'Marketing', alwaysFirst).team_id, 'T02');
});

test('Form answer lookup is case-insensitive', () => {
  assert.equal(context.answer_({'Full Name':['Alan Participant']}, 'Full name'), 'Alan Participant');
});

test('response tab name is normalized when capitalization differs', () => {
  const responseTab = { name:'Form responses', getName(){ return this.name; }, setName(name){ this.name=name; } };
  const workbook = { getSheets(){ return [responseTab]; } };
  context.ensureFormResponsesTab_(workbook);
  assert.equal(responseTab.getName(), 'Form Responses');
});

test('only correctable missing-name and portfolio reviews are auto-retried', () => {
  assert.equal(context.isRepairableReview_('Portfolio is not on the approved Portfolios list.'), true);
  assert.equal(context.isRepairableReview_('Missing full name.'), true);
  assert.equal(context.isRepairableReview_('Possible duplicate name and portfolio; organizer review required.'), false);
});
