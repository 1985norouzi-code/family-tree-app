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
assert.deepEqual(dadNode.childGroups[0].children[1].childGroups[0].children[0].relationTypes, ['step']);

const largePersons = [];
const largeFamilies = [];
const largeLinks = [];
for (let generation = 0; generation < 6; generation++) {
  const count = 2 ** generation;
  for (let i = 0; i < count; i++) {
    largePersons.push({id:`L${generation}-${i}`,first_name:`نفر ${generation}-${i}`,last_name:'آزمایشی',birth_date_persian:String(1300 + generation * 25)});
  }
}
for (let generation = 0; generation < 5; generation++) {
  for (let i = 0; i < 2 ** generation; i++) {
    const familyId = `LF${generation}-${i}`;
    largeFamilies.push({id:familyId,partner1_id:`L${generation}-${i}`,partner2_id:null});
    for (const childIndex of [i * 2, i * 2 + 1]) {
      largeLinks.push({family_id:familyId,child_id:`L${generation + 1}-${childIndex}`,relation_to_partner1:'biological',relation_to_partner2:'biological'});
    }
  }
}
const largeTree = buildTreeModel({persons:largePersons,families:largeFamilies,familyChildren:largeLinks}, {defaultDepth:2});
assert.equal(largePersons.length, 63);
assert.equal(largeTree.roots.length, 1);
assert.equal(largeTree.roots[0].childGroups[0].children.length, 2);
assert.equal(largeTree.roots[0].childGroups[0].children[0].childGroups[0].children[0].collapsed, true);
const largeExpanded = buildTreeModel({persons:largePersons,families:largeFamilies,familyChildren:largeLinks}, {expandAll:true});
assert.equal(largeExpanded.roots[0].childGroups[0].children[1].childGroups[0].children[0].childGroups[0].children.length, 2);

const indexHtml = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
assert.match(indexHtml, /id="fatherSelect" data-combo="father_id"/);
assert.match(indexHtml, /جست‌وجوی نام یا تاریخ تولد همسر/);
assert.match(indexHtml, /id="expandTreeBtn"/);
assert.match(indexHtml, /ui-helpers\.js/);
assert.match(app, /setComboItems\(\$\('#spouseSelect'\)/);
assert.match(app, /data-tree-toggle/);
assert.match(app, /profilePersonCombo/);
assert.match(indexHtml, /id="addUserForm"/);
assert.match(indexHtml, /فهرست کاربران و سطح دسترسی/);
assert.match(indexHtml, /id="usersList"/);
assert.match(indexHtml, /id="userSearch"/);
assert.match(indexHtml, /id="loginHandoffText"/);
assert.doesNotMatch(indexHtml, /id="usersBody"/);
assert.match(app, /roleDescriptions/);
assert.match(app, /مدیر اصلی/);
assert.match(app, /refreshProfiles\(\)/);
assert.match(app, /showLoginHandoff/);
assert.match(app, /profilesError/);
assert.match(app, /demo-viewer/);
assert.match(indexHtml, /<option value="viewer" selected>بیننده/);
assert.match(indexHtml, /id="newUserPersonSelect"/);
assert.match(indexHtml, /id="newUserBranchSelect"/);
assert.match(indexHtml, /id="zoomInTreeBtn"/);
assert.match(indexHtml, /class="tree-viewport"/);
assert.match(app, /functions\.invoke\('admin-create-user'/);
assert.match(app, /action: 'reset_password'/);
assert.match(app, /action: 'set_active'/);
assert.match(app, /در حالت نمایش، کاربر نمونه به فهرست زیر اضافه شد/);
assert.doesNotMatch(app, /SUPABASE_SERVICE_ROLE_KEY|service_role/i);
assert.match(app, /tree-canvas/);
assert.match(app, /branchPalette/);
assert.match(app, /fitTreeBtn/);
const edgeFunction = fs.readFileSync(path.join(root, 'supabase/functions/admin-create-user/index.ts'), 'utf8');
assert.match(edgeFunction, /SUPABASE_SERVICE_ROLE_KEY/);
assert.match(edgeFunction, /requireActiveAdmin/);
assert.match(edgeFunction, /profile\?\.role !== "admin"/);
assert.match(edgeFunction, /email_confirm: true/);
assert.match(edgeFunction, /username@family-tree\.local|family-tree\.local/);
assert.match(edgeFunction, /deleteAuthUser\(userId\)/);
assert.match(edgeFunction, /https:\/\/1985norouzi-code\.github\.io/);
assert.doesNotMatch(edgeFunction, /console\.(log|error|warn)/);
const supabaseConfig = fs.readFileSync(path.join(root, 'supabase/config.toml'), 'utf8');
assert.match(supabaseConfig, /\[functions\.admin-create-user\][\s\S]*verify_jwt = true/);
const readme = fs.readFileSync(path.join(root, 'README.md'), 'utf8');
assert.match(readme, /supabase functions deploy admin-create-user/);
assert.match(readme, /هرگز نباید در `config\.js`/);

// Incident safeguards: editing the sole admin must never look like Add User,
// and creating a user must never overwrite/return the caller's profile.
assert.match(indexHtml, /این فرم حساب جدید می‌سازد/);
assert.match(indexHtml, /ساخت حساب کاربر جدید/);
assert.match(app, /ویرایش حساب موجود؛ این کاربر جدید نمی‌سازد/);
assert.match(app, /ذخیره‌ی ویرایش حساب موجود/);
assert.match(app, /نام نمایشی: «\$\{oldProfile\.display_name/);
assert.match(app, /سطح دسترسی: «\$\{roleLabel\(oldProfile\.role\)\}» ← «\$\{roleLabel\(payload\.role\)\}»/);
assert.match(app, /values\.username === 'admin'/);
assert.match(app, /createdProfile\.id === currentProfile\.id/);
assert.match(app, /createdProfile\.username.*values\.username/);
assert.match(app, /کاربر تازه در فهرست کاربران پیدا نشد/);
assert.match(app, /roleLocked/);
assert.match(app, /نقش مدیر اصلی برای جلوگیری از قفل شدن حساب قفل است/);
assert.match(app, /فقط مدیر اصلی می‌تواند کاربر تازه بسازد/);
assert.match(app, /usersTab.*classList\.remove\('hidden'\)/);
assert.match(edgeFunction, /username === "admin"/);
assert.match(edgeFunction, /createUser\(req, body, caller\.id\)/);
assert.match(edgeFunction, /userId === callerId/);
assert.match(edgeFunction, /cleanString\(savedProfile\.id\) === callerId/);
assert.match(edgeFunction, /cleanString\(target\.username\)\.toLowerCase\(\) === "admin"/);
assert.match(sql, /lower\(old\.username\) = 'admin'/);
assert.match(sql, /auth\.uid\(\) = old\.id and old\.role = 'admin'/);
assert.match(sql, /آخرین مدیر فعال را نمی‌توان از مدیریت خارج یا غیرفعال کرد/);
assert.match(sql, /profiles_protect_delete/);
const safeguardMigration = fs.readFileSync(path.join(root, 'admin-safeguard-migration.sql'), 'utf8');
assert.match(safeguardMigration, /create or replace function public\.protect_profile_fields/);
assert.match(safeguardMigration, /drop trigger if exists profiles_protect/);
assert.match(safeguardMigration, /set display_name = 'نوروز نوروزی', role = 'admin', is_active = true/);

console.log('Duplicate labels, combobox filtering, and tree model checks passed.');

// Persian kinship calculator: reciprocal, in-law, cousin, step and no-path cases.
const { calculateKinship, calculateKinshipMap } = require('../kinship.js');
const kinPersons = [];
const kinFamilies = [];
const kinLinks = [];
const addKinPerson = (id, firstName, gender) => kinPersons.push({id, first_name:firstName, last_name:'خویشاوند', gender, birth_date_persian:'۱۳۶۰'});
const addKinFamily = (id, partner1, partner2, children = []) => {
  kinFamilies.push({id, partner1_id:partner1, partner2_id:partner2});
  for (const child of children) {
    const spec = typeof child === 'string' ? {id:child} : child;
    kinLinks.push({
      family_id:id, child_id:spec.id,
      relation_to_partner1:spec.relation1 || 'biological',
      relation_to_partner2:spec.relation2 || 'biological'
    });
  }
};
[
  ['pgf','جد پدری','M'],['pgm','مادربزرگ پدری','F'],['mgf','پدربزرگ مادری','M'],['mgm','مادربزرگ مادری','F'],
  ['father','پدر','M'],['p-uncle','عمو','M'],['p-aunt','عمه','F'],
  ['mother','مادر','F'],['m-uncle','دایی','M'],['m-aunt','خاله','F'],
  ['ego','نوروز','M'],['sister','خواهر','F'],['brother','برادر','M'],
  ['wife','همسر','F'],['wife-father','سید عمران','M'],['wife-mother','مادرخانوم','F'],
  ['wife-brother','برادرخانوم','M'],['wife-sister','خواهرخانوم','F'],['wife-sister-husband','باجناق','M'],
  ['sister-husband','شوهرخواهر','M'],['brother-wife','زن برادر','F'],
  ['nephew','حامد','M'],['niece','برادرزاده','F'],
  ['son','پسر','M'],['daughter','دختر','F'],['son-wife','عروس','F'],['daughter-husband','داماد','M'],
  ['grandson','نوه','M'],['great-nephew','نوه خواهر','M'],
  ['p-cousin-m','پسرعمو','M'],['p-cousin-f','دخترعمه','F'],['m-cousin-m','پسردایی','M'],['m-cousin-f','دخترخاله','F'],
  ['cousin-child','فرزند پسرعمو','M'],['stepmother','نامادری','F'],['half-brother','برادر ناتنی','M'],
  ['stepfather','ناپدری','M'],['step-sister','ناخواهری','F'],['unrelated','بیگانه','U'],['unknown-cousin','فرزند عمو','U']
].forEach(([id,name,gender]) => addKinPerson(id,name,gender));
addKinFamily('kf-paternal-grandparents','pgf','pgm',['father','p-uncle','p-aunt']);
addKinFamily('kf-maternal-grandparents','mgf','mgm',['mother','m-uncle','m-aunt']);
addKinFamily('kf-parents','father','mother',['ego','sister','brother']);
addKinFamily('kf-ego','ego','wife',['son','daughter']);
addKinFamily('kf-wife-parents','wife-father','wife-mother',['wife','wife-brother','wife-sister']);
addKinFamily('kf-wife-sister','wife-sister-husband','wife-sister');
addKinFamily('kf-sister','sister-husband','sister',['nephew']);
addKinFamily('kf-brother','brother','brother-wife',['niece']);
addKinFamily('kf-nephew','nephew',null,['great-nephew']);
addKinFamily('kf-son','son','son-wife',['grandson']);
addKinFamily('kf-daughter','daughter-husband','daughter');
addKinFamily('kf-p-uncle','p-uncle',null,['p-cousin-m','unknown-cousin']);
addKinFamily('kf-p-aunt',null,'p-aunt',['p-cousin-f']);
addKinFamily('kf-m-uncle','m-uncle',null,['m-cousin-m']);
addKinFamily('kf-m-aunt',null,'m-aunt',['m-cousin-f']);
addKinFamily('kf-cousin','p-cousin-m',null,['cousin-child']);
addKinFamily('kf-father-stepmother','father','stepmother',['half-brother']);
addKinFamily('kf-mother-stepfather','stepfather','mother');
addKinFamily('kf-stepfather-child','stepfather',null,['step-sister']);
const kinContext = {persons:kinPersons, families:kinFamilies, familyChildren:kinLinks};
const kinLabel = (from,to) => calculateKinship(kinContext,from,to).label;

assert.equal(kinLabel('ego','ego'), 'خود شما');
assert.equal(kinLabel('ego','father'), 'پدر');
assert.equal(kinLabel('ego','mother'), 'مادر');
assert.equal(kinLabel('ego','pgf'), 'پدربزرگ پدری');
assert.equal(kinLabel('ego','mgm'), 'مادربزرگ مادری');
assert.equal(kinLabel('ego','son'), 'پسر');
assert.equal(kinLabel('ego','daughter'), 'دختر');
assert.equal(kinLabel('ego','grandson'), 'نوه‌ی پسری');
assert.equal(kinLabel('ego','sister'), 'خواهر');
assert.equal(kinLabel('ego','brother'), 'برادر');
assert.equal(kinLabel('ego','wife'), 'همسر');
assert.equal(kinLabel('ego','nephew'), 'خواهرزاده');
assert.equal(calculateKinship(kinContext,'ego','nephew').sentence, 'حامد خویشاوند، خواهرزاده توست.');
assert.equal(calculateKinship(kinContext,'ego','nephew').reverseLabel, 'دایی');
assert.equal(kinLabel('nephew','ego'), 'دایی');
assert.equal(kinLabel('ego','niece'), 'برادرزاده');
assert.equal(kinLabel('ego','great-nephew'), 'نوه‌ی خواهر');
assert.equal(kinLabel('ego','p-uncle'), 'عمو');
assert.equal(kinLabel('ego','p-aunt'), 'عمه');
assert.equal(kinLabel('ego','m-uncle'), 'دایی');
assert.equal(kinLabel('ego','m-aunt'), 'خاله');
assert.equal(kinLabel('ego','p-cousin-m'), 'پسرعمو');
assert.equal(kinLabel('ego','p-cousin-f'), 'دخترعمه');
assert.equal(kinLabel('ego','m-cousin-m'), 'پسردایی');
assert.equal(kinLabel('ego','m-cousin-f'), 'دخترخاله');
assert.equal(kinLabel('ego','unknown-cousin'), 'فرزندعمو');
assert.equal(kinLabel('ego','cousin-child'), 'فرزند پسرعمو');
assert.equal(kinLabel('cousin-child','ego'), 'پسرعموی پدر');
assert.equal(kinLabel('ego','wife-father'), 'پدرخانوم');
assert.equal(calculateKinship(kinContext,'ego','wife-father').reverseLabel, 'داماد');
assert.equal(kinLabel('wife-father','ego'), 'داماد');
assert.equal(kinLabel('ego','wife-mother'), 'مادرخانوم');
assert.equal(kinLabel('ego','wife-brother'), 'برادرخانوم');
assert.equal(kinLabel('ego','wife-sister'), 'خواهرخانوم');
assert.equal(kinLabel('wife','brother'), 'برادرشوهر');
assert.equal(kinLabel('wife','sister'), 'خواهرشوهر');
assert.equal(kinLabel('wife','wife-father'), 'پدر');
assert.equal(kinLabel('wife','father'), 'پدرشوهر');
assert.equal(kinLabel('ego','sister-husband'), 'شوهرخواهر');
assert.equal(kinLabel('ego','brother-wife'), 'زن‌برادر');
assert.equal(kinLabel('ego','son-wife'), 'عروس');
assert.equal(kinLabel('ego','daughter-husband'), 'داماد');
assert.equal(kinLabel('ego','wife-sister-husband'), 'باجناق');
assert.equal(kinLabel('wife','brother-wife'), 'جاری');
assert.equal(kinLabel('ego','half-brother'), 'برادر ناتنی');
assert.equal(kinLabel('ego','step-sister'), 'ناخواهری');
assert.equal(kinLabel('ego','stepmother'), 'نامادری');
assert.equal(kinLabel('ego','stepfather'), 'ناپدری');
assert.equal(calculateKinship(kinContext,'ego','unrelated').found, false);
assert.match(calculateKinship(kinContext,'ego','unrelated').sentence, /رابطه‌ای بین شما و بیگانه خویشاوند پیدا نشد/);
assert.deepEqual(calculateKinship(kinContext,'ego','nephew').chain.map(step=>step.label),
  ['شما','پدر','خواهر','خواهرزاده']);
assert.equal(calculateKinshipMap(kinContext,'ego').get('wife-father').label, 'پدرخانوم');

// Direct adoptive/foster/step qualifiers and cycle safety in a separate graph.
const qualifierContext = {
  persons:[
    {id:'child',first_name:'فرزند',gender:'F'},
    {id:'adoptive-father',first_name:'پدرخوانده',gender:'M'},
    {id:'foster-mother',first_name:'مادر سرپرست',gender:'F'},
    {id:'step-son',first_name:'ناپسری',gender:'M'},
    {id:'cycle-a',first_name:'چرخه الف',gender:'M'},
    {id:'cycle-b',first_name:'چرخه ب',gender:'F'}
  ],
  families:[
    {id:'qf1',partner1_id:'adoptive-father',partner2_id:null},
    {id:'qf2',partner1_id:null,partner2_id:'foster-mother'},
    {id:'qf3',partner1_id:'child',partner2_id:null},
    {id:'qf4',partner1_id:'cycle-a',partner2_id:'cycle-b'},
    {id:'qf5',partner1_id:'cycle-b',partner2_id:'cycle-a'}
  ],
  familyChildren:[
    {family_id:'qf1',child_id:'child',relation_to_partner1:'adoptive',relation_to_partner2:'biological'},
    {family_id:'qf2',child_id:'child',relation_to_partner1:'biological',relation_to_partner2:'foster'},
    {family_id:'qf3',child_id:'step-son',relation_to_partner1:'step',relation_to_partner2:'biological'},
    {family_id:'qf4',child_id:'cycle-a',relation_to_partner1:'biological',relation_to_partner2:'biological'}
  ]
};
assert.equal(calculateKinship(qualifierContext,'child','adoptive-father').label, 'پدرخوانده');
assert.equal(calculateKinship(qualifierContext,'child','foster-mother').label, 'مادر سرپرست');
assert.equal(calculateKinship(qualifierContext,'child','step-son').label, 'ناپسری');
assert.equal(calculateKinship(qualifierContext,'cycle-a','cycle-b').found, true);

// UI wiring: dedicated tab, searchable self/target, detail card and demo examples.
assert.match(indexHtml, /data-tab="kinship">نسبت با من/);
assert.match(indexHtml, /id="kinshipSelfSelect"/);
assert.match(indexHtml, /من در درخت کی هستم؟/);
assert.match(indexHtml, /id="kinshipTargetSelect"/);
assert.match(indexHtml, /kinship\.js/);
assert.match(app, /currentProfile\?\.person_id/);
assert.match(app, /sessionPersonId/);
assert.match(app, /kinshipCardHtml\(person\.id\)/);
assert.match(app, /calculateKinshipMap/);
assert.match(app, /ثبت دائمی شخص متناظر را مدیر اصلی/);
assert.match(app, /person_id: 'demo-3'/);
assert.match(app, /خواهرزاده‌ی رضا/);
assert.match(app, /پدرخانوم رضا/);
assert.match(fs.readFileSync(path.join(root,'sw.js'),'utf8'), /family-tree-shell-v6[\s\S]*kinship\.js/);
assert.match(readme, /نسبت خویشاوندی با کاربر واردشده/);
assert.match(readme, /profiles\.person_id/);

console.log('Persian kinship calculator checks passed.');
