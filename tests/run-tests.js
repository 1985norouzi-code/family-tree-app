'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { buildGedcom, validateGedcom } = require('../gedcom.js');

const root = path.join(__dirname, '..');
const persons = [
  {id:'p1',first_name:'علی',last_name:'نمونه',gender:'M',birth_date:'1931-03-21',birth_date_persian:'۱۳۱۰/۰۱/۰۱',is_living:false},
  {id:'p2',first_name:'فاطمه',last_name:'نمونه',gender:'F',birth_date_persian:'۱۳۱۵',is_living:false},
  {id:'p3',first_name:'رضا',last_name:'نمونه',gender:'M',is_living:true},
  {id:'p4',first_name:'حسن',last_name:'نمونه',gender:'M',is_living:true}
];
const families = [
  {id:'f1',partner1_id:'p1',partner2_id:'p2',marriage_date:'1951-03-21',marriage_date_persian:'۱۳۳۰/۰۱/۰۱',marriage_place:'رشت'},
  {id:'f2',partner1_id:'p4',partner2_id:null}
];
const familyChildren = [
  {family_id:'f1',child_id:'p3',relation_to_partner1:'biological',relation_to_partner2:'step'},
  {family_id:'f2',child_id:'p3',relation_to_partner1:'adoptive',relation_to_partner2:'biological'}
];
const gedcom = buildGedcom({persons, families, familyChildren});
const validation = validateGedcom(gedcom);
assert.equal(validation.ok, true, validation.errors.join(', '));
assert.match(gedcom, /2 VERS 5\.5\.1/);
assert.match(gedcom, /1 CHAR UTF-8/);
assert.match(gedcom, /2 DATE 21 MAR 1931/);
assert.match(gedcom, /تاریخ تولد شمسی: ۱۳۱۰\/۰۱\/۰۱/);
assert.match(gedcom, /نامادری/);
assert.match(gedcom, /2 PEDI adopted/);
assert.match(gedcom, /1 MARR\n2 DATE 21 MAR 1951/);
assert.equal((gedcom.match(/0 @I\d+@ INDI/g) || []).length, 4);
assert.equal((gedcom.match(/0 @F\d+@ FAM/g) || []).length, 2);

const sample = fs.readFileSync(path.join(root, 'sample-family-tree.ged'), 'utf8');
assert.equal(validateGedcom(sample).ok, true, 'sample GEDCOM must validate');

const sql = fs.readFileSync(path.join(root, 'database-schema.sql'), 'utf8');
for (const table of ['profiles','persons','families','family_children','change_requests','change_log']) {
  assert.match(sql, new RegExp(`alter table public\\.${table} enable row level security`));
}
for (const role of ['admin','branch_editor','contributor','viewer']) assert.match(sql, new RegExp(role));
assert.match(sql, /branch_person_ids/);
assert.match(sql, /create_person_in_family/);
assert.match(sql, /review_change_request/);
assert.doesNotMatch(sql, /service[_-]?role/i);

const app = fs.readFileSync(path.join(root, 'app.js'), 'utf8');
assert.doesNotMatch(app, /admin123|cousin123|viewer123|localStorage/);
assert.match(app, /signInWithPassword/);
assert.match(app, /حالت نمایش/);
const configExample = fs.readFileSync(path.join(root, 'config.example.js'), 'utf8');
assert.match(configExample, /REPLACE_WITH_SUPABASE_PUBLISHABLE_KEY/);
assert.doesNotMatch(configExample, /sb_secret_|service_role/i);

console.log('All family-tree checks passed.');
console.log(`GEDCOM: ${validation.defined} records, ${validation.referenced} referenced xrefs.`);
