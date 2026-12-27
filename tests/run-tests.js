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

// Duplicate-name labels, searchable filtering, and expandable-tree logic.
const { personLabel, filterPeople, buildTreeModel, normalizeSearch } = require('../ui-helpers.js');
const duplicatePersons = [
  {id:'g1',first_name:'نوروز',last_name:'نوروزی',gender:'M',birth_date_persian:'۱۳۰۰',death_date_persian:'۱۳۷۰'},
  {id:'gm',first_name:'مریم',last_name:'نوروزی',gender:'F',birth_date:'1930-01-01'},
  {id:'dad',first_name:'داوود',last_name:'نوروزی',gender:'M'},
  {id:'n1',first_name:'نوروز',last_name:'نوروزی',gender:'M',birth_date_persian:'۱۳۶۴/۰۱/۰۱'},
  {id:'n2',first_name:'نوروز',last_name:'نوروزی',gender:'M'},
  {id:'wife',first_name:'مریم',last_name:'نوروزی',gender:'F',birth_date_persian:'۱۳۶۸'},
  {id:'son',first_name:'داوود',last_name:'نوروزی',gender:'M',birth_date_persian:'۱۳۹۵'}
];
const duplicateFamilies = [
  {id:'df1',partner1_id:'g1',partner2_id:'gm'},
  {id:'df2',partner1_id:'dad',partner2_id:null},
  {id:'df3',partner1_id:'n1',partner2_id:'wife'},
  {id:'df4',partner1_id:'n2',partner2_id:null}
];
const duplicateLinks = [
  {family_id:'df1',child_id:'dad',relation_to_partner1:'biological',relation_to_partner2:'biological'},
  {family_id:'df2',child_id:'n1',relation_to_partner1:'biological',relation_to_partner2:'biological'},
  {family_id:'df2',child_id:'n2',relation_to_partner1:'biological',relation_to_partner2:'biological'},
  {family_id:'df3',child_id:'son',relation_to_partner1:'biological',relation_to_partner2:'biological'},
  // Intermarriage/duplicate branch: son also linked under n2 to exercise duplicate safeguards.
  {family_id:'df4',child_id:'son',relation_to_partner1:'step',relation_to_partner2:'biological'}
];
const duplicateContext = {persons:duplicatePersons,families:duplicateFamilies,familyChildren:duplicateLinks};
assert.match(personLabel(duplicatePersons[0], duplicateContext), /نوروز نوروزی — تولد ۱۳۰۰؛ فوت ۱۳۷۰/);
assert.match(personLabel(duplicatePersons[3], duplicateContext), /تولد ۱۳۶۴\/۰۱\/۰۱/);
assert.match(personLabel(duplicatePersons[4], duplicateContext), /تولد نامشخص؛ فرزند داوود نوروزی/);
assert.equal(normalizeSearch('نوروز ۱۳۶۴'), 'نوروز 1364');
assert.equal(filterPeople(duplicatePersons, 'نوروز 1364', duplicateContext)[0].id, 'n1');
assert.equal(filterPeople(duplicatePersons, 'مریم 1930', duplicateContext)[0].id, 'gm');
assert.equal(filterPeople(duplicatePersons, 'نوروز', duplicateContext).length, 7);
const manyPeople = Array.from({length:600}, (_,i)=>({id:`m${i}`,first_name:'نوروز',last_name:'نوروزی',birth_date_persian:String(1300+i)}));
assert.equal(filterPeople(manyPeople, 'نوروز 1899', {persons:manyPeople,families:[],familyChildren:[]})[0].id, 'm599');

const initialTree = buildTreeModel(duplicateContext, {defaultDepth:1});
assert.equal(initialTree.roots.length, 1);
assert.equal(initialTree.roots[0].personId, 'g1');
assert.deepEqual(initialTree.roots[0].spouseIds, ['gm']);
assert.equal(initialTree.roots[0].childGroups[0].children[0].personId, 'dad');
assert.equal(initialTree.roots[0].childGroups[0].children[0].collapsed, true);
const expandedTree = buildTreeModel(duplicateContext, {defaultDepth:1, expandedKeys:['dad','n1','n2']});
const dadNode = expandedTree.roots[0].childGroups[0].children[0];
assert.deepEqual(dadNode.childGroups[0].children.map(node=>node.personId), ['n1','n2']);
assert.equal(dadNode.childGroups[0].children[1].childGroups[0].children[0].duplicate, true);
const collapsedTree = buildTreeModel(duplicateContext, {expandAll:true, collapsedKeys:['g1']});
assert.equal(collapsedTree.roots[0].collapsed, true);
assert.equal(collapsedTree.roots[0].childGroups.length, 0);
assert.ok(initialTree.allExpandableKeys.includes('n1'));

const indexHtml = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
assert.match(indexHtml, /id="fatherSelect" data-combo="father_id"/);
assert.match(indexHtml, /جست‌وجوی نام یا تاریخ تولد همسر/);
assert.match(indexHtml, /id="expandTreeBtn"/);
assert.match(indexHtml, /ui-helpers\.js/);
assert.match(app, /setComboItems\(\$\('#spouseSelect'\)/);
assert.match(app, /data-tree-toggle/);
assert.match(app, /profilePersonCombo/);
console.log('Duplicate labels, combobox filtering, and tree model checks passed.');
