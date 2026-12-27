'use strict';

const config = window.FAMILY_TREE_CONFIG || {};
const $ = selector => document.querySelector(selector);
const $$ = selector => [...document.querySelectorAll(selector)];
const roleNames = {
  admin: 'مدیر کل',
  branch_editor: 'ویرایشگر شاخه',
  contributor: 'مشارکت‌کننده با تأیید مدیر',
  viewer: 'بیننده'
};
const relationNames = {
  biological: 'زیستی',
  step: 'ناتنی',
  adoptive: 'فرزندخواندگی',
  foster: 'سرپرستی موقت'
};

let supabase = null;
let demoMode = false;
let currentProfile = null;
let persons = [];
let families = [];
let familyChildren = [];
let profiles = [];
let changeRequests = [];
let auditRows = [];
let selectedId = null;

const demoPersons = [
  {id:'demo-1',first_name:'علی',last_name:'نمونه',gender:'M',birth_date_persian:'۱۳۱۰',death_date_persian:'۱۳۸۰',is_living:false,note:'شخص ساختگی'},
  {id:'demo-2',first_name:'فاطمه',last_name:'نمونه',gender:'F',birth_date_persian:'۱۳۱۵',death_date_persian:'۱۳۹۰',is_living:false,note:'شخص ساختگی'},
  {id:'demo-3',first_name:'رضا',last_name:'نمونه',gender:'M',birth_date_persian:'۱۳۴۰',is_living:true},
  {id:'demo-4',first_name:'مریم',last_name:'نمونه',gender:'F',birth_date_persian:'۱۳۴۵',is_living:true},
  {id:'demo-5',first_name:'زهرا',last_name:'نمونه',gender:'F',birth_date_persian:'۱۳۴۴',is_living:true},
  {id:'demo-6',first_name:'امیر',last_name:'نمونه',gender:'M',birth_date_persian:'۱۳۷۰',is_living:true}
];
const demoFamilies = [
  {id:'demo-f1',partner1_id:'demo-1',partner2_id:'demo-2'},
  {id:'demo-f2',partner1_id:'demo-3',partner2_id:'demo-5'}
];
const demoLinks = [
  {family_id:'demo-f1',child_id:'demo-3',relation_to_partner1:'biological',relation_to_partner2:'biological'},
  {family_id:'demo-f1',child_id:'demo-4',relation_to_partner1:'biological',relation_to_partner2:'biological'},
  {family_id:'demo-f2',child_id:'demo-6',relation_to_partner1:'biological',relation_to_partner2:'biological'}
];

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, ch => ({
    '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'
  }[ch]));
}
function faNumber(value) { return Number(value || 0).toLocaleString('fa-IR'); }
function personById(id) { return persons.find(p => p.id === id) || null; }
function familyById(id) { return families.find(f => f.id === id) || null; }
function fullName(person) {
  return person ? `${person.first_name || ''} ${person.last_name || ''}`.trim() : '—';
}
function showGlobal(message, isError = false) {
  const box = $('#globalMessage');
  box.textContent = message || '';
  box.classList.toggle('hidden', !message);
  box.style.borderRightColor = isError ? 'var(--danger)' : 'var(--gold)';
}
function configReady() {
  return Boolean(config.supabaseUrl && config.supabasePublishableKey &&
    !String(config.supabasePublishableKey).includes('REPLACE_WITH'));
}
async function getSupabase() {
  if (supabase) return supabase;
  if (!configReady()) {
    throw new Error('کلید publishable پروژه هنوز در config.js وارد نشده است. راهنمای README را ببین.');
  }
  const module = await import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm');
  supabase = module.createClient(config.supabaseUrl, config.supabasePublishableKey, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
  });
  return supabase;
}
function loginEmail(value) {
  const clean = value.trim().toLowerCase();
  if (clean.includes('@')) return clean;
  return `${clean}@${config.usernameEmailDomain || 'family-tree.local'}`;
}

async function loadData() {
  if (demoMode) {
    persons = structuredClone(demoPersons);
    families = structuredClone(demoFamilies);
    familyChildren = structuredClone(demoLinks);
    profiles = [currentProfile];
    changeRequests = [];
    auditRows = [];
    selectedId = selectedId || 'demo-6';
    render();
    return;
  }
  const client = await getSupabase();
  const queries = [
    client.from('persons').select('*').is('deleted_at', null).order('created_at'),
    client.from('families').select('*').is('deleted_at', null).order('created_at'),
    client.from('family_children').select('*'),
    client.from('profiles').select('*').order('display_name'),
    client.from('change_requests').select('*').order('created_at', { ascending: false }).limit(200)
  ];
  if (currentProfile?.role === 'admin') {
    queries.push(client.from('change_log').select('*').order('created_at', { ascending: false }).limit(100));
  }
  const results = await Promise.all(queries);
  const failed = results.find(result => result.error);
  if (failed) throw failed.error;
  [persons, families, familyChildren, profiles, changeRequests] = results.map(result => result.data || []);
  auditRows = results[5]?.data || [];
  if (!selectedId || !personById(selectedId)) selectedId = persons[0]?.id || null;
  render();
}

async function enterApp(profile) {
  currentProfile = profile;
  $('#loginView').classList.add('hidden');
  $('#appView').classList.remove('hidden');
  $('#welcome').textContent = `سلام ${profile.display_name}`;
  $('#modeBadge').textContent = demoMode ? 'حالت نمایش — داده‌ی ساختگی' : 'متصل به دیتابیس مرکزی';
  await loadData();
  const branch = personById(profile.branch_root_person_id);
  $('#roleText').textContent = `نقش شما: ${roleNames[profile.role] || profile.role}` +
    (branch ? ` ـ شاخه‌ی ${fullName(branch)}` : '') +
    (demoMode ? ' ـ هیچ داده‌ای ذخیره نمی‌شود' : '');
  $('#usersTab').classList.toggle('hidden', profile.role !== 'admin');
  $('#auditTab').classList.toggle('hidden', profile.role !== 'admin');
  $('#personTab').classList.toggle('hidden', profile.role === 'viewer');
  $('#linkTab').classList.toggle('hidden', profile.role === 'viewer');
  $('#requestsTab').classList.toggle('hidden', !['admin','contributor','branch_editor'].includes(profile.role));
  $('#personFormHelp').textContent =
    profile.role === 'admin' ? 'مدیر می‌تواند شخص را مستقیم به هر جای درخت اضافه یا ویرایش کند.' :
    profile.role === 'branch_editor' ? 'برای افزودن شخص، پدر/مادر یا همسری را انتخاب کن که داخل شاخه‌ی توست. حذف با تأیید مدیر انجام می‌شود.' :
    profile.role === 'contributor' ? 'ثبت تو به‌صورت درخواست برای مدیر فرستاده می‌شود و بعد از تأیید وارد درخت می‌شود.' :
    'نقش بیننده فقط مشاهده می‌کند.';
}

async function restoreSession() {
  if (!configReady()) {
    showGlobal('برنامه آماده است، ولی کلید publishable Supabase هنوز در config.js وارد نشده؛ فعلاً فقط حالت نمایش کار می‌کند.');
    return;
  }
  try {
    const client = await getSupabase();
    const { data: { session } } = await client.auth.getSession();
    if (!session) return;
    const { data: profile, error } = await client.from('profiles').select('*').eq('id', session.user.id).single();
    if (error) throw error;
    if (!profile.is_active) {
      showGlobal('حسابت ساخته شده ولی هنوز مدیر آن را فعال نکرده است.', true);
      return;
    }
    await enterApp(profile);
  } catch (error) {
    showGlobal(error.message || 'بازیابی ورود انجام نشد.', true);
  }
}

$('#loginForm').addEventListener('submit', async event => {
  event.preventDefault();
  $('#loginError').textContent = '';
  $('#loginBtn').disabled = true;
  try {
    const client = await getSupabase();
    const { data, error } = await client.auth.signInWithPassword({
      email: loginEmail($('#loginId').value),
      password: $('#password').value
    });
    if (error) throw error;
    const { data: profile, error: profileError } = await client
      .from('profiles').select('*').eq('id', data.user.id).single();
    if (profileError) throw profileError;
    if (!profile.is_active) {
      await client.auth.signOut();
      throw new Error('حسابت هنوز توسط مدیر فعال نشده است.');
    }
    demoMode = false;
    showGlobal('');
    await enterApp(profile);
  } catch (error) {
    $('#loginError').textContent = error.message || 'ورود انجام نشد.';
  } finally {
    $('#loginBtn').disabled = false;
  }
});

$('#demoBtn').addEventListener('click', async () => {
  demoMode = true;
  showGlobal('حالت نمایش است: آدم‌ها ساختگی‌اند و هیچ تغییری در دیتابیس واقعی ذخیره نمی‌شود.');
  await enterApp({
    id: 'demo-admin', username: 'demo', display_name: 'مدیر نمونه',
    role: 'admin', branch_root_person_id: null, is_active: true
  });
});

$('#logoutBtn').addEventListener('click', async () => {
  if (!demoMode && supabase) await supabase.auth.signOut();
  location.reload();
});
$('#refreshBtn').addEventListener('click', async () => {
  try { await loadData(); showGlobal('اطلاعات تازه شد.'); }
  catch (error) { showGlobal(error.message, true); }
});

$$('.tabs button').forEach(button => {
  button.addEventListener('click', () => {
    $$('.tabs button').forEach(item => item.classList.remove('active'));
    button.classList.add('active');
    $$('.tab').forEach(tab => tab.classList.add('hidden'));
    $(`#tab-${button.dataset.tab}`).classList.remove('hidden');
  });
});
function openTab(name) {
  document.querySelector(`[data-tab="${name}"]`)?.click();
}

function parentsOf(personId) {
  const result = [];
  for (const link of familyChildren.filter(item => item.child_id === personId)) {
    const family = familyById(link.family_id);
    if (!family) continue;
    if (family.partner1_id) result.push({ person: personById(family.partner1_id), relation: link.relation_to_partner1, family });
    if (family.partner2_id) result.push({ person: personById(family.partner2_id), relation: link.relation_to_partner2, family });
  }
  return result.filter(item => item.person);
}
function spousesOf(personId) {
  return families
    .filter(f => f.partner1_id === personId || f.partner2_id === personId)
    .map(f => personById(f.partner1_id === personId ? f.partner2_id : f.partner1_id))
    .filter(Boolean);
}
function childrenOf(personId) {
  const familyIds = families
    .filter(f => f.partner1_id === personId || f.partner2_id === personId)
    .map(f => f.id);
  return familyChildren
    .filter(link => familyIds.includes(link.family_id))
    .map(link => personById(link.child_id))
    .filter(Boolean);
}
function siblingsOf(person) {
  const parentIds = new Set(parentsOf(person.id).map(item => item.person.id));
  if (!parentIds.size) return [];
  return persons.filter(other => other.id !== person.id &&
    parentsOf(other.id).some(item => parentIds.has(item.person.id)));
}
function generation(person, seen = new Set()) {
  if (!person || seen.has(person.id)) return 0;
  seen.add(person.id);
  const parents = parentsOf(person.id).map(item => item.person);
  return parents.length ? 1 + Math.max(...parents.map(parent => generation(parent, new Set(seen)))) : 0;
}
function dateLabel(person) {
  const birth = person.birth_date_persian || person.birth_date_text || person.birth_date || '';
  const death = person.death_date_persian || person.death_date_text || person.death_date || '';
  return [birth ? `تولد: ${birth}` : '', death ? `فوت: ${death}` : ''].filter(Boolean).join(' ـ ');
}
function personCard(person) {
  return `<article class="person ${person.id === selectedId ? 'selected' : ''}" data-person-id="${escapeHtml(person.id)}">
    <div class="avatar">${person.gender === 'F' ? '👩' : person.gender === 'M' ? '👨' : '👤'}</div>
    <div class="name">${escapeHtml(fullName(person))}</div>
    <div class="meta">${escapeHtml(dateLabel(person))}${person.birth_place ? `<br>${escapeHtml(person.birth_place)}` : ''}</div>
  </article>`;
}
function optionsFor(list, emptyLabel, selected = '') {
  return `<option value="">${escapeHtml(emptyLabel)}</option>` + list.map(person =>
    `<option value="${escapeHtml(person.id)}" ${person.id === selected ? 'selected' : ''}>${escapeHtml(fullName(person))}</option>`
  ).join('');
}
function familyLabel(family) {
  const names = [personById(family.partner1_id), personById(family.partner2_id)]
    .filter(Boolean).map(fullName).join(' و ');
  return names || 'خانواده‌ی بدون نام';
}

function render() {
  $('#statPeople').textContent = faNumber(persons.length);
  $('#statFamilies').textContent = faNumber(families.length);
  $('#statUsers').textContent = faNumber(profiles.length);
  const generations = {};
  for (const person of persons) {
    const level = generation(person);
    (generations[level] ||= []).push(person);
  }
  $('#statGenerations').textContent = faNumber(Object.keys(generations).length);
  $('#tree').innerHTML = Object.keys(generations).sort((a,b) => a-b).map(level =>
    `<div class="generation"><h3>نسل ${faNumber(Number(level)+1)}</h3>${generations[level].map(personCard).join('')}</div>`
  ).join('') || '<p>هنوز کسی در درخت ثبت نشده است.</p>';

  const query = $('#search').value.trim().toLowerCase();
  $('#peopleList').innerHTML = persons.filter(person =>
    `${fullName(person)} ${person.birth_place || ''} ${person.note || ''}`.toLowerCase().includes(query)
  ).map(personCard).join('') || '<p>کسی پیدا نشد.</p>';

  const editingId = $('#personForm').elements.id.value;
  const candidates = persons.filter(person => person.id !== editingId);
  $('#fatherSelect').innerHTML = optionsFor(candidates.filter(p => p.gender !== 'F'), 'بدون والد اول / بعداً', $('#fatherSelect').value);
  $('#motherSelect').innerHTML = optionsFor(candidates.filter(p => p.gender !== 'M'), 'بدون والد دوم / بعداً', $('#motherSelect').value);
  $('#spouseSelect').innerHTML = optionsFor(candidates, 'بدون همسر / بعداً', $('#spouseSelect').value);
  $('#childSelect').innerHTML = optionsFor(persons, 'انتخاب فرزند', $('#childSelect').value);
  $('#familySelect').innerHTML = '<option value="">انتخاب خانواده</option>' + families.map(family =>
    `<option value="${escapeHtml(family.id)}">${escapeHtml(familyLabel(family))}</option>`).join('');

  renderDetail();
  renderRequests();
  renderUsers();
  renderAudit();
}

function renderDetail() {
  const person = personById(selectedId);
  if (!person) {
    $('#detail').textContent = 'یک نفر را از درخت انتخاب کن.';
    return;
  }
  const list = items => items.length ? items.map(item => escapeHtml(fullName(item))).join('، ') : 'ثبت نشده';
  const parents = parentsOf(person.id).map(item =>
    `${escapeHtml(fullName(item.person))} (${relationNames[item.relation] || item.relation})`).join('، ') || 'ثبت نشده';
  $('#detail').innerHTML = `<h3 style="margin-top:0">${escapeHtml(fullName(person))}</h3>
    <ul>
      <li>والدین: ${parents}</li>
      <li>همسرها: ${list(spousesOf(person.id))}</li>
      <li>فرزندان: ${list(childrenOf(person.id))}</li>
      <li>خواهر و برادرها: ${list(siblingsOf(person))}</li>
      ${dateLabel(person) ? `<li>${escapeHtml(dateLabel(person))}</li>` : ''}
      ${person.note ? `<li>یادداشت: ${escapeHtml(person.note)}</li>` : ''}
    </ul>
    ${currentProfile.role !== 'viewer' ? '<button type="button" class="secondary" id="editSelectedBtn">ویرایش این شخص</button>' : ''}`;
  $('#editSelectedBtn')?.addEventListener('click', () => fillPersonForm(person));
}
document.addEventListener('click', event => {
  const card = event.target.closest('[data-person-id]');
  if (card) {
    selectedId = card.dataset.personId;
    render();
  }
});
$('#search').addEventListener('input', render);

function fillPersonForm(person) {
  const form = $('#personForm');
  form.reset();
  form.elements.id.value = person.id;
  for (const field of ['first_name','last_name','gender','birth_date','birth_date_persian','birth_place',
    'death_date','death_date_persian','death_place','note']) {
    if (form.elements[field]) form.elements[field].value = person[field] || '';
  }
  form.elements.is_living.checked = person.is_living !== false;
  render();
  const parents = parentsOf(person.id);
  $('#fatherSelect').value = parents[0]?.person.id || '';
  $('#motherSelect').value = parents[1]?.person.id || '';
  form.elements.relation_to_father.value = parents[0]?.relation || 'biological';
  form.elements.relation_to_mother.value = parents[1]?.relation || 'biological';
  $('#spouseSelect').value = spousesOf(person.id)[0]?.id || '';
  $('#personFormTitle').textContent = `ویرایش ${fullName(person)}`;
  $('#savePersonBtn').textContent = currentProfile.role === 'contributor' ? 'فرستادن درخواست ویرایش' : 'ذخیره‌ی ویرایش';
  $('#deletePersonBtn').classList.remove('hidden');
  openTab('person');
}
function clearPersonForm() {
  const form = $('#personForm');
  form.reset();
  form.elements.id.value = '';
  form.elements.is_living.checked = true;
  $('#personFormTitle').textContent = 'افزودن شخص به همان درخت';
  $('#savePersonBtn').textContent = currentProfile.role === 'contributor' ? 'فرستادن درخواست افزودن' : 'ثبت در درخت مشترک';
  $('#deletePersonBtn').classList.add('hidden');
  $('#personMessage').textContent = '';
  render();
}
$('#clearPersonBtn').addEventListener('click', clearPersonForm);

function personPayload(formData) {
  const value = name => String(formData.get(name) || '').trim() || null;
  return {
    first_name: value('first_name'),
    last_name: value('last_name'),
    gender: value('gender') || 'U',
    birth_date: value('birth_date'),
    birth_date_persian: value('birth_date_persian'),
    birth_place: value('birth_place'),
    death_date: value('death_date'),
    death_date_persian: value('death_date_persian'),
    death_place: value('death_place'),
    note: value('note'),
    is_living: formData.get('is_living') === 'on'
  };
}
function findFamily(partner1, partner2) {
  return families.find(family =>
    (family.partner1_id === partner1 && family.partner2_id === partner2) ||
    (family.partner1_id === partner2 && family.partner2_id === partner1) ||
    (!partner2 && (family.partner1_id === partner1 || family.partner2_id === partner1) &&
      (!family.partner1_id || !family.partner2_id))
  );
}
async function ensureFamily(client, partner1, partner2, marriage = {}) {
  const existing = findFamily(partner1, partner2);
  if (existing) return existing.id;
  const { data, error } = await client.from('families').insert({
    partner1_id: partner1 || null,
    partner2_id: partner2 || null,
    marriage_date: marriage.marriage_date || null,
    marriage_date_persian: marriage.marriage_date_persian || null,
    marriage_place: marriage.marriage_place || null,
    created_by: currentProfile.id,
    updated_by: currentProfile.id
  }).select('id').single();
  if (error) throw error;
  families.push({ id: data.id, partner1_id: partner1, partner2_id: partner2 });
  return data.id;
}

$('#personForm').addEventListener('submit', async event => {
  event.preventDefault();
  if (demoMode) {
    $('#personMessage').textContent = 'در حالت نمایش چیزی ذخیره نمی‌شود.';
    return;
  }
  const formData = new FormData(event.target);
  const id = String(formData.get('id') || '');
  const payload = personPayload(formData);
  const fatherId = String(formData.get('father_id') || '');
  const motherId = String(formData.get('mother_id') || '');
  const spouseId = String(formData.get('spouse_id') || '');
  const relationFather = String(formData.get('relation_to_father') || 'biological');
  const relationMother = String(formData.get('relation_to_mother') || 'biological');
  const marriage = {
    marriage_date: String(formData.get('marriage_date') || '') || null,
    marriage_date_persian: String(formData.get('marriage_date_persian') || '').trim() || null,
    marriage_place: String(formData.get('marriage_place') || '').trim() || null
  };
  $('#savePersonBtn').disabled = true;
  try {
    const client = await getSupabase();

    if (currentProfile.role === 'contributor') {
      let familyId = null;
      if (fatherId || motherId) familyId = findFamily(fatherId, motherId)?.id || null;
      const { error } = await client.from('change_requests').insert({
        requested_by: currentProfile.id,
        change_type: id ? 'update_person' : 'create_person',
        entity_type: 'persons',
        entity_id: id || null,
        payload: {
          ...payload,
          family_id: familyId,
          father_id: fatherId || null,
          mother_id: motherId || null,
          spouse_id: spouseId || null,
          relation_to_partner1: relationFather,
          relation_to_partner2: relationMother
        }
      });
      if (error) throw error;
      $('#personMessage').textContent = 'درخواست برای مدیر فرستاده شد.';
      await loadData();
      return;
    }

    if (id) {
      const { error } = await client.from('persons')
        .update({ ...payload, updated_by: currentProfile.id }).eq('id', id);
      if (error) throw error;
      selectedId = id;
      $('#personMessage').textContent = 'ویرایش ذخیره شد. برای تغییر پیوندها از بخش «پیوند فرزند موجود» استفاده کن.';
    } else if (fatherId || motherId) {
      const familyId = await ensureFamily(client, fatherId || null, motherId || null);
      const { data, error } = await client.rpc('create_person_in_family', {
        p_person: payload,
        p_family_id: familyId,
        p_relation_to_partner1: fatherId ? relationFather : 'biological',
        p_relation_to_partner2: motherId ? relationMother : 'biological'
      });
      if (error) throw error;
      selectedId = data;
      if (spouseId) await ensureFamily(client, selectedId, spouseId, marriage);
      $('#personMessage').textContent = 'شخص به درخت مشترک اضافه شد.';
    } else if (spouseId) {
      const { data, error } = await client.rpc('create_spouse_person', {
        p_existing_person_id: spouseId,
        p_person: payload,
        p_marriage_date: marriage.marriage_date,
        p_marriage_date_persian: marriage.marriage_date_persian,
        p_marriage_place: marriage.marriage_place
      });
      if (error) throw error;
      selectedId = data;
      $('#personMessage').textContent = 'همسر به درخت مشترک اضافه شد.';
    } else if (currentProfile.role === 'admin') {
      const { data, error } = await client.from('persons').insert({
        ...payload, created_by: currentProfile.id, updated_by: currentProfile.id
      }).select('id').single();
      if (error) throw error;
      selectedId = data.id;
      $('#personMessage').textContent = 'شخص اضافه شد؛ بعداً می‌توانی او را به خانواده پیوند بدهی.';
    } else {
      throw new Error('برای افزودن در شاخه‌ی خودت، پدر/مادر یا همسری از داخل همان شاخه انتخاب کن.');
    }
    await loadData();
    clearPersonForm();
    openTab('tree');
  } catch (error) {
    $('#personMessage').textContent = error.message || 'ثبت انجام نشد.';
    $('#personMessage').className = 'error';
  } finally {
    $('#savePersonBtn').disabled = false;
  }
});

$('#deletePersonBtn').addEventListener('click', async () => {
  const id = $('#personForm').elements.id.value;
  if (!id || demoMode) return;
  if (!confirm('این شخص از نمایش درخت حذف شود؟ سابقه‌ی تغییر در تاریخچه می‌ماند.')) return;
  try {
    const client = await getSupabase();
    if (currentProfile.role === 'admin') {
      const { error } = await client.from('persons')
        .update({ deleted_at: new Date().toISOString(), updated_by: currentProfile.id }).eq('id', id);
      if (error) throw error;
    } else {
      const { error } = await client.from('change_requests').insert({
        requested_by: currentProfile.id,
        change_type: 'delete_person',
        entity_type: 'persons',
        entity_id: id,
        payload: { person_id: id }
      });
      if (error) throw error;
    }
    selectedId = null;
    await loadData();
    clearPersonForm();
    openTab('tree');
  } catch (error) {
    showGlobal(error.message, true);
  }
});

$('#linkForm').addEventListener('submit', async event => {
  event.preventDefault();
  if (demoMode) {
    $('#linkMessage').textContent = 'در حالت نمایش چیزی ذخیره نمی‌شود.';
    return;
  }
  const data = Object.fromEntries(new FormData(event.target));
  try {
    const client = await getSupabase();
    if (currentProfile.role === 'contributor') {
      const { error } = await client.from('change_requests').insert({
        requested_by: currentProfile.id,
        change_type: 'link_child',
        entity_type: 'family_children',
        entity_id: data.child_id,
        payload: data
      });
      if (error) throw error;
      $('#linkMessage').textContent = 'درخواست پیوند برای مدیر فرستاده شد.';
    } else {
      const { error } = await client.from('family_children').upsert({
        family_id: data.family_id,
        child_id: data.child_id,
        relation_to_partner1: data.relation_to_partner1,
        relation_to_partner2: data.relation_to_partner2,
        created_by: currentProfile.id
      }, { onConflict: 'family_id,child_id' });
      if (error) throw error;
      $('#linkMessage').textContent = 'پیوند ثبت شد.';
    }
    await loadData();
  } catch (error) {
    $('#linkMessage').textContent = error.message;
    $('#linkMessage').className = 'error';
  }
});

function renderRequests() {
  const box = $('#requestsList');
  if (!changeRequests.length) {
    box.innerHTML = '<p>درخواستی وجود ندارد.</p>';
    return;
  }
  box.innerHTML = changeRequests.map(request => {
    const requester = profiles.find(profile => profile.id === request.requested_by);
    const title = request.payload?.first_name
      ? `${request.payload.first_name} ${request.payload.last_name || ''}`.trim()
      : request.change_type;
    return `<article class="notice" style="margin:12px 0">
      <b>${escapeHtml(title)}</b> ـ ${escapeHtml(request.change_type)} ـ وضعیت: ${escapeHtml(request.status)}<br>
      <span class="small">درخواست‌دهنده: ${escapeHtml(requester?.display_name || 'نامشخص')} ـ ${escapeHtml(new Date(request.created_at).toLocaleString('fa-IR'))}</span>
      ${currentProfile.role === 'admin' && request.status === 'pending' && !demoMode ? `
        <div class="actions">
          <button type="button" data-review="${escapeHtml(request.id)}" data-approve="true">تأیید و اعمال</button>
          <button type="button" class="danger" data-review="${escapeHtml(request.id)}" data-approve="false">رد</button>
        </div>` : ''}
    </article>`;
  }).join('');
  box.querySelectorAll('[data-review]').forEach(button => {
    button.addEventListener('click', async () => {
      try {
        const client = await getSupabase();
        const { error } = await client.rpc('review_change_request', {
          p_request_id: button.dataset.review,
          p_approve: button.dataset.approve === 'true',
          p_review_note: null
        });
        if (error) throw error;
        await loadData();
      } catch (error) {
        showGlobal(error.message, true);
      }
    });
  });
}

function profilePersonOptions(selected) {
  return '<option value="">—</option>' + persons.map(person =>
    `<option value="${escapeHtml(person.id)}" ${person.id === selected ? 'selected' : ''}>${escapeHtml(fullName(person))}</option>`
  ).join('');
}
function renderUsers() {
  const body = $('#usersBody');
  if (currentProfile?.role !== 'admin') {
    body.innerHTML = '';
    return;
  }
  body.innerHTML = profiles.map(profile => `<tr data-profile-row="${escapeHtml(profile.id)}">
    <td dir="ltr">${escapeHtml(profile.username)}</td>
    <td><input data-field="display_name" value="${escapeHtml(profile.display_name)}"></td>
    <td><select data-field="role">${Object.entries(roleNames).map(([value,label]) =>
      `<option value="${value}" ${profile.role === value ? 'selected' : ''}>${label}</option>`).join('')}</select></td>
    <td><select data-field="person_id">${profilePersonOptions(profile.person_id)}</select></td>
    <td><select data-field="branch_root_person_id">${profilePersonOptions(profile.branch_root_person_id)}</select></td>
    <td><input type="checkbox" data-field="is_active" ${profile.is_active ? 'checked' : ''} style="width:auto"></td>
    <td><button type="button" data-save-profile="${escapeHtml(profile.id)}">ذخیره</button></td>
  </tr>`).join('');
  body.querySelectorAll('[data-save-profile]').forEach(button => {
    button.addEventListener('click', async () => {
      if (demoMode) return;
      const row = button.closest('[data-profile-row]');
      const value = field => row.querySelector(`[data-field="${field}"]`);
      const payload = {
        display_name: value('display_name').value.trim(),
        role: value('role').value,
        person_id: value('person_id').value || null,
        branch_root_person_id: value('branch_root_person_id').value || null,
        is_active: value('is_active').checked
      };
      if (payload.role === 'branch_editor' && !payload.branch_root_person_id) {
        $('#usersMessage').textContent = 'برای ویرایشگر شاخه باید شخص شروع شاخه انتخاب شود.';
        return;
      }
      try {
        const client = await getSupabase();
        const { error } = await client.from('profiles').update(payload).eq('id', button.dataset.saveProfile);
        if (error) throw error;
        $('#usersMessage').textContent = 'حساب کاربر ذخیره شد.';
        await loadData();
      } catch (error) {
        $('#usersMessage').textContent = error.message;
      }
    });
  });
}

function renderAudit() {
  const box = $('#auditList');
  if (currentProfile?.role !== 'admin') {
    box.innerHTML = '';
    return;
  }
  box.innerHTML = auditRows.length ? auditRows.map(row => {
    const actor = profiles.find(profile => profile.id === row.actor_id);
    return `<p class="notice">${escapeHtml(new Date(row.created_at).toLocaleString('fa-IR'))} ـ
      ${escapeHtml(actor?.display_name || 'سیستم')} ـ ${escapeHtml(row.action)} ـ ${escapeHtml(row.entity_type)}</p>`;
  }).join('') : '<p>هنوز تغییری ثبت نشده است.</p>';
}

$('#exportBtn').addEventListener('click', () => {
  const text = window.FamilyGedcom.buildGedcom({
    persons, families, familyChildren
  });
  const validation = window.FamilyGedcom.validateGedcom(text);
  if (!validation.ok) {
    showGlobal(`خروجی GEDCOM معتبر نشد: ${validation.errors.join('، ')}`, true);
    return;
  }
  const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = demoMode ? 'family-tree-demo.ged' : 'family-tree.ged';
  link.click();
  URL.revokeObjectURL(link.href);
  showGlobal('فایل GEDCOM نسخه‌ی 5.5.1 با UTF-8 ساخته شد.');
});

if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
restoreSession();
