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
let expandedTreeKeys = new Set();
let collapsedTreeKeys = new Set();
let expandAllTree = false;
let lastTreeModel = { roots: [], expandableKeys: [], allExpandableKeys: [] };
let treeZoom = 0.9;
let treeDragMoved = false;
const comboStates = new WeakMap();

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
function fullName(person) { return window.FamilyUi.fullName(person); }
function uiContext() { return { persons, families, familyChildren }; }
function personLabel(person) { return window.FamilyUi.personLabel(person, uiContext()); }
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
    (branch ? ` ـ شاخه‌ی ${personLabel(branch)}` : '') +
    (demoMode ? ' ـ هیچ داده‌ای ذخیره نمی‌شود' : '');
  const isActiveAdmin = profile.role === 'admin' && profile.is_active !== false;
  $('#usersTab').classList.toggle('hidden', !isActiveAdmin);
  $('#addUserForm').classList.toggle('hidden', !isActiveAdmin);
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
  const birth = window.FamilyUi.birthDate(person);
  const death = window.FamilyUi.deathDate(person);
  return [birth ? `تولد: ${birth}` : 'تولد نامشخص', death ? `فوت: ${death}` : ''].filter(Boolean).join(' ـ ');
}
function personCard(person) {
  return `<article class="person ${person.id === selectedId ? 'selected' : ''}" data-person-id="${escapeHtml(person.id)}">
    <div class="avatar">${person.gender === 'F' ? '👩' : person.gender === 'M' ? '👨' : '👤'}</div>
    <div class="name">${escapeHtml(fullName(person))}</div>
    <div class="meta">${escapeHtml(personLabel(person).split(' — ').slice(1).join(' — '))}${person.birth_place ? `<br>${escapeHtml(person.birth_place)}` : ''}</div>
  </article>`;
}
function personComboItems(list) {
  return window.FamilyUi.filterPeople(list, '', uiContext()).map(person => ({
    id: person.id,
    label: personLabel(person),
    meta: [person.birth_place, person.note].filter(Boolean).join(' ـ '),
    search: window.FamilyUi.personSearchText(person, uiContext())
  }));
}
function familyComboItems() {
  return families.map(family => {
    const partners = [personById(family.partner1_id), personById(family.partner2_id)].filter(Boolean);
    const marriage = family.marriage_date_persian || family.marriage_date_text || family.marriage_date || '';
    return {
      id: family.id,
      label: partners.map(personLabel).join(' و ') || 'خانواده‌ی بدون نام',
      meta: marriage ? `ازدواج: ${marriage}` : '',
      search: window.FamilyUi.normalizeSearch([
        ...partners.map(person => window.FamilyUi.personSearchText(person, uiContext())), marriage, family.marriage_place
      ].filter(Boolean).join(' '))
    };
  }).sort((a,b) => a.label.localeCompare(b.label, 'fa'));
}
function comboParts(element) {
  return {
    hidden: element.querySelector('input[type="hidden"]'),
    input: element.querySelector('.combo-input'),
    list: element.querySelector('.combo-list'),
    clear: element.querySelector('.combo-clear'),
    selected: element.querySelector('.combo-selected')
  };
}
function closeCombo(element) {
  const { input, list } = comboParts(element);
  list.classList.add('hidden');
  input.setAttribute('aria-expanded', 'false');
}
function syncCombo(element) {
  const state = comboStates.get(element);
  if (!state) return;
  const { hidden, input, clear, selected } = comboParts(element);
  const item = state.items.find(candidate => candidate.id === hidden.value);
  if (hidden.value && !item) hidden.value = '';
  input.value = item?.label || '';
  selected.textContent = item ? `انتخاب شده: ${item.label}` : (state.required ? 'یک نفر را از فهرست انتخاب کن.' : '');
  clear.classList.toggle('hidden', !item);
}
function setComboValue(element, id) {
  if (!element) return;
  comboParts(element).hidden.value = id || '';
  syncCombo(element);
  closeCombo(element);
}
function renderComboOptions(element) {
  const state = comboStates.get(element);
  const { hidden, input, list } = comboParts(element);
  const selectedItem = state.items.find(item => item.id === hidden.value);
  const query = selectedItem && input.value === selectedItem.label ? '' : input.value;
  const tokens = window.FamilyUi.normalizeSearch(query).split(' ').filter(Boolean);
  const matches = state.items.filter(item => tokens.every(token => item.search.includes(token)));
  state.filtered = matches.slice(0, 60);
  state.activeIndex = Math.min(state.activeIndex || 0, Math.max(state.filtered.length - 1, 0));
  const emptyOption = !state.required && !query
    ? `<button type="button" class="combo-option" data-combo-value="">${escapeHtml(state.emptyLabel)}</button>` : '';
  list.innerHTML = emptyOption + (state.filtered.length ? state.filtered.map((item, index) =>
    `<button type="button" role="option" aria-selected="${item.id === hidden.value}" class="combo-option ${index === state.activeIndex ? 'active' : ''}" data-combo-value="${escapeHtml(item.id)}">${escapeHtml(item.label)}${item.meta ? `<span class="meta">${escapeHtml(item.meta)}</span>` : ''}</button>`
  ).join('') : `<div class="combo-empty">کسی با این جست‌وجو پیدا نشد. نام یا تاریخ تولد را کوتاه‌تر بنویس.</div>`) +
    (matches.length > state.filtered.length ? `<div class="combo-empty">${faNumber(matches.length)} نتیجه پیدا شد؛ ${faNumber(state.filtered.length)} تای اول نشان داده می‌شود. جست‌وجو را دقیق‌تر کن.</div>` : '');
  list.classList.remove('hidden');
  input.setAttribute('aria-expanded', 'true');
  list.querySelectorAll('[data-combo-value]').forEach(option => {
    option.addEventListener('mousedown', event => {
      event.preventDefault();
      setComboValue(element, option.dataset.comboValue);
    });
  });
}
function initCombo(element, options = {}) {
  if (!element || comboStates.has(element)) return;
  const state = { items: [], emptyLabel: options.emptyLabel || 'بدون انتخاب', required: Boolean(options.required), filtered: [], activeIndex: 0 };
  comboStates.set(element, state);
  const { hidden, input, clear } = comboParts(element);
  input.addEventListener('focus', () => { input.select(); renderComboOptions(element); });
  input.addEventListener('click', () => renderComboOptions(element));
  input.addEventListener('input', () => {
    hidden.value = '';
    comboParts(element).selected.textContent = 'از فهرست یک نفر را انتخاب کن تا اشتباه نشود.';
    clear.classList.add('hidden');
    state.activeIndex = 0;
    renderComboOptions(element);
  });
  input.addEventListener('keydown', event => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      renderComboOptions(element);
      state.activeIndex = Math.max(0, Math.min(state.filtered.length - 1,
        state.activeIndex + (event.key === 'ArrowDown' ? 1 : -1)));
      renderComboOptions(element);
    } else if (event.key === 'Enter' && state.filtered[state.activeIndex]) {
      event.preventDefault();
      setComboValue(element, state.filtered[state.activeIndex].id);
    } else if (event.key === 'Escape') {
      syncCombo(element);
      closeCombo(element);
    }
  });
  input.addEventListener('blur', () => setTimeout(() => { syncCombo(element); closeCombo(element); }, 120));
  clear.addEventListener('click', () => { setComboValue(element, ''); input.focus(); renderComboOptions(element); });
}
function setComboItems(element, items, options = {}) {
  if (!element) return;
  initCombo(element, options);
  const state = comboStates.get(element);
  state.items = items;
  if (options.emptyLabel) state.emptyLabel = options.emptyLabel;
  if ('required' in options) state.required = Boolean(options.required);
  syncCombo(element);
}
function familyLabel(family) {
  const partners = [personById(family.partner1_id), personById(family.partner2_id)].filter(Boolean);
  return partners.map(personLabel).join(' و ') || 'خانواده‌ی بدون نام';
}
const branchPalette = ['#22804e', '#2f6f9f', '#8a5aa6', '#b07d19', '#b5526b', '#3d7a78'];
function compactDate(value) {
  const text = String(value || '').trim();
  const year = text.match(/[0-9۰-۹٠-٩]{4}/)?.[0];
  return year || text;
}
function treePersonHtml(person, options = {}) {
  if (!person) return '';
  const birth = window.FamilyUi.birthDate(person);
  const death = window.FamilyUi.deathDate(person);
  const duplicateName = options.duplicateNames?.has(window.FamilyUi.normalizeSearch(fullName(person)));
  const meta = [
    birth ? `تولد ${duplicateName ? birth : compactDate(birth)}` : 'تولد نامشخص',
    death ? `فوت ${compactDate(death)}` : ''
  ].filter(Boolean).join(' ـ ');
  return `<article class="tree-person ${options.spouse ? 'spouse' : ''} ${person.id === selectedId ? 'selected' : ''}" data-person-id="${escapeHtml(person.id)}" tabindex="0" title="${escapeHtml(personLabel(person))}">
    <div class="avatar">${person.gender === 'F' ? '👩' : person.gender === 'M' ? '👨' : '👤'}</div>
    <div class="name">${escapeHtml(fullName(person))}</div>
    <div class="meta">${escapeHtml(meta)}</div>
  </article>`;
}
function treeNodeHtml(node, context) {
  const person = personById(node.personId);
  const spouses = node.spouseIds.map(personById).filter(Boolean);
  const hasVisibleChildren = !node.collapsed && node.childGroups.some(group => group.children.length);
  const toggle = node.hasChildren && !node.duplicate && !node.cycle
    ? `<button type="button" class="branch-toggle" data-tree-toggle="${escapeHtml(node.key)}" aria-expanded="${!node.collapsed}" title="${node.collapsed ? 'باز کردن شاخه' : 'بستن شاخه'}">${node.collapsed ? `+ ${faNumber(node.childCount)}` : '−'}</button>` : '';
  const badges = [
    node.cycle ? '<span class="duplicate-badge">چرخه؛ ادامه ندارد</span>' : '',
    node.duplicate ? '<span class="duplicate-badge">در شاخه‌ی دیگر هم هست</span>' : '',
    ...(node.relationTypes || []).map(type => `<span class="relation-badge">${escapeHtml(relationNames[type] || type)}</span>`)
  ].filter(Boolean).join(' ');
  const groups = hasVisibleChildren ? node.childGroups.map((group, groupIndex) => {
    const spouse = personById(group.spouseId);
    const tone = branchPalette[(context.tone + groupIndex + node.depth) % branchPalette.length];
    const children = `<ul>${group.children.map(child => treeNodeHtml(child, { ...context, tone: (context.tone + groupIndex) % branchPalette.length })).join('')}</ul>`;
    if (node.childGroups.length > 1 && spouse) {
      return `<li class="family-group" style="--branch:${tone}"><div class="family-branch-label">فرزندان با ${escapeHtml(fullName(spouse))}</div>${children}</li>`;
    }
    return group.children.map(child => treeNodeHtml(child, { ...context, tone })).join('');
  }).join('') : '';
  const childrenHtml = hasVisibleChildren ? `<ul>${groups}</ul>` : '';
  return `<li style="--branch:${branchPalette[context.tone % branchPalette.length]}">
    <div class="tree-unit ${node.hasChildren ? 'has-children' : ''} ${hasVisibleChildren ? 'expanded' : ''}">
      <div class="tree-couple">${treePersonHtml(person, context)}${spouses.map(spouse =>
        `<span class="spouse-link" aria-label="همسر">♥</span>${treePersonHtml(spouse, { ...context, spouse: true })}`).join('')}</div>
      ${badges ? `<div>${badges}</div>` : ''}
      ${toggle}
    </div>${childrenHtml}</li>`;
}
function applyTreeZoom() {
  const canvas = $('#treeCanvas');
  if (!canvas) return;
  canvas.style.zoom = String(treeZoom);
  $('#treeZoomLabel').textContent = `${faNumber(Math.round(treeZoom * 100))}٪`;
}
function renderTree() {
  lastTreeModel = window.FamilyUi.buildTreeModel(
    { persons, families, familyChildren },
    { defaultDepth: 2, expandedKeys: expandedTreeKeys, collapsedKeys: collapsedTreeKeys, expandAll: expandAllTree }
  );
  const nameCounts = new Map();
  for (const person of persons) {
    const key = window.FamilyUi.normalizeSearch(fullName(person));
    nameCounts.set(key, (nameCounts.get(key) || 0) + 1);
  }
  const duplicateNames = new Set([...nameCounts].filter(([, count]) => count > 1).map(([key]) => key));
  $('#tree').innerHTML = lastTreeModel.roots.length
    ? `<div class="tree-canvas" id="treeCanvas"><ul>${lastTreeModel.roots.map((root, index) =>
        treeNodeHtml(root, { duplicateNames, tone: index })).join('')}</ul></div>`
    : '<p class="tree-empty">هنوز کسی در درخت ثبت نشده است.</p>';
  applyTreeZoom();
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
  renderTree();
  renderPeople();

  const editingId = $('#personForm').elements.id.value;
  const candidates = persons.filter(person => person.id !== editingId);
  setComboItems($('#fatherSelect'), personComboItems(candidates.filter(p => p.gender !== 'F')), { emptyLabel: 'بدون والد اول / بعداً' });
  setComboItems($('#motherSelect'), personComboItems(candidates.filter(p => p.gender !== 'M')), { emptyLabel: 'بدون والد دوم / بعداً' });
  setComboItems($('#spouseSelect'), personComboItems(candidates), { emptyLabel: 'بدون همسر / بعداً' });
  setComboItems($('#childSelect'), personComboItems(persons), { required: true });
  setComboItems($('#familySelect'), familyComboItems(), { required: true });
  setComboItems($('#newUserPersonSelect'), personComboItems(persons), { emptyLabel: 'بدون شخص متناظر' });
  setComboItems($('#newUserBranchSelect'), personComboItems(persons), { emptyLabel: 'بدون شروع شاخه' });

  renderDetail();
  renderRequests();
  renderUsers();
  renderAudit();
}

function renderPeople() {
  const query = $('#search').value;
  $('#peopleList').innerHTML = window.FamilyUi.filterPeople(persons, query, uiContext())
    .map(personCard).join('') || '<p>کسی با این جست‌وجو پیدا نشد.</p>';
}
function renderDetail() {
  const person = personById(selectedId);
  if (!person) {
    $('#detail').textContent = 'یک نفر را از درخت انتخاب کن.';
    return;
  }
  const list = items => items.length ? items.map(item => escapeHtml(personLabel(item))).join('، ') : 'ثبت نشده';
  const parents = parentsOf(person.id).map(item =>
    `${escapeHtml(personLabel(item.person))} (${relationNames[item.relation] || item.relation})`).join('، ') || 'ثبت نشده';
  $('#detail').innerHTML = `<h3 style="margin-top:0">${escapeHtml(personLabel(person))}</h3>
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
  if (treeDragMoved) { treeDragMoved = false; return; }
  const toggle = event.target.closest('[data-tree-toggle]');
  if (toggle) {
    const key = toggle.dataset.treeToggle;
    const wasCollapsed = toggle.getAttribute('aria-expanded') !== 'true';
    if (wasCollapsed) {
      collapsedTreeKeys.delete(key);
      expandedTreeKeys.add(key);
    } else {
      if (expandAllTree) {
        expandedTreeKeys = new Set(lastTreeModel.allExpandableKeys.filter(item => item !== key));
        expandAllTree = false;
      }
      expandedTreeKeys.delete(key);
      collapsedTreeKeys.add(key);
    }
    renderTree();
    return;
  }
  const card = event.target.closest('[data-person-id]');
  if (card) {
    selectedId = card.dataset.personId;
    render();
  }
});
document.addEventListener('keydown', event => {
  const card = event.target.closest?.('[data-person-id]');
  if (card && (event.key === 'Enter' || event.key === ' ')) {
    event.preventDefault();
    selectedId = card.dataset.personId;
    render();
  }
});
$('#search').addEventListener('input', renderPeople);
$('#expandTreeBtn').addEventListener('click', () => {
  expandAllTree = true;
  collapsedTreeKeys.clear();
  renderTree();
});
$('#collapseTreeBtn').addEventListener('click', () => {
  expandAllTree = false;
  expandedTreeKeys.clear();
  collapsedTreeKeys = new Set(lastTreeModel.allExpandableKeys);
  renderTree();
});
function setTreeZoom(value) {
  treeZoom = Math.max(0.45, Math.min(1.5, value));
  applyTreeZoom();
}
$('#zoomInTreeBtn').addEventListener('click', () => setTreeZoom(treeZoom + 0.1));
$('#zoomOutTreeBtn').addEventListener('click', () => setTreeZoom(treeZoom - 0.1));
$('#fitTreeBtn').addEventListener('click', () => {
  const viewport = $('#tree');
  const canvas = $('#treeCanvas');
  if (!canvas) return;
  const unzoomedWidth = canvas.scrollWidth / treeZoom;
  setTreeZoom(Math.min(1, Math.max(0.45, (viewport.clientWidth - 24) / unzoomedWidth)));
  viewport.scrollTo({ left: 0, top: 0, behavior: 'smooth' });
});
$('#resetTreeBtn').addEventListener('click', () => {
  expandAllTree = false;
  expandedTreeKeys.clear();
  collapsedTreeKeys.clear();
  treeZoom = 0.9;
  renderTree();
  $('#tree').scrollTo({ left: 0, top: 0, behavior: 'smooth' });
});
(() => {
  const viewport = $('#tree');
  let dragging = false, startX = 0, startY = 0, startLeft = 0, startTop = 0;
  viewport.addEventListener('pointerdown', event => {
    if (event.pointerType !== 'mouse' || event.button !== 0) return;
    dragging = true; treeDragMoved = false;
    startX = event.clientX; startY = event.clientY;
    startLeft = viewport.scrollLeft; startTop = viewport.scrollTop;
  });
  viewport.addEventListener('pointermove', event => {
    if (!dragging) return;
    const dx = event.clientX - startX, dy = event.clientY - startY;
    if (Math.abs(dx) + Math.abs(dy) > 5) {
      treeDragMoved = true;
      viewport.classList.add('dragging');
    }
    viewport.scrollLeft = startLeft - dx;
    viewport.scrollTop = startTop - dy;
  });
  const stop = () => { dragging = false; viewport.classList.remove('dragging'); setTimeout(() => { treeDragMoved = false; }, 80); };
  viewport.addEventListener('pointerup', stop);
  viewport.addEventListener('pointercancel', stop);
  viewport.addEventListener('pointerleave', stop);
})();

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
  setComboValue($('#fatherSelect'), parents[0]?.person.id || '');
  setComboValue($('#motherSelect'), parents[1]?.person.id || '');
  form.elements.relation_to_father.value = parents[0]?.relation || 'biological';
  form.elements.relation_to_mother.value = parents[1]?.relation || 'biological';
  setComboValue($('#spouseSelect'), spousesOf(person.id)[0]?.id || '');
  $('#personFormTitle').textContent = `ویرایش ${personLabel(person)}`;
  $('#savePersonBtn').textContent = currentProfile.role === 'contributor' ? 'فرستادن درخواست ویرایش' : 'ذخیره‌ی ویرایش';
  $('#deletePersonBtn').classList.remove('hidden');
  openTab('person');
}
function clearPersonForm() {
  const form = $('#personForm');
  form.reset();
  form.elements.id.value = '';
  form.elements.is_living.checked = true;
  for (const id of ['#fatherSelect','#motherSelect','#spouseSelect']) setComboValue($(id), '');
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
  if (!data.family_id || !data.child_id) {
    $('#linkMessage').textContent = 'خانواده و فرزند را از فهرست جست‌وجو انتخاب کن.';
    $('#linkMessage').className = 'error';
    return;
  }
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
      ? personLabel({ ...request.payload, id: request.entity_id || request.id })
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

function profilePersonCombo(profile, field) {
  const selected = profile[field] || '';
  return `<div class="combobox profile-combo" data-profile-combo="${escapeHtml(profile.id)}:${field}">
    <input type="hidden" data-field="${field}" value="${escapeHtml(selected)}">
    <input class="combo-input" type="search" autocomplete="off" role="combobox" aria-expanded="false" aria-autocomplete="list" placeholder="جست‌وجوی نام یا تولد...">
    <button type="button" class="combo-clear hidden" aria-label="پاک کردن انتخاب">×</button>
    <div class="combo-list hidden" role="listbox"></div>
    <div class="combo-selected" aria-live="polite"></div>
  </div>`;
}
async function invokeAdminUserFunction(payload) {
  const client = await getSupabase();
  const { data, error } = await client.functions.invoke('admin-create-user', { body: payload });
  if (error) {
    let message = error.message || 'عملیات کاربر انجام نشد.';
    try {
      const details = await error.context?.json?.();
      if (details?.error) message = details.error;
    } catch {}
    throw new Error(message);
  }
  if (data?.error) throw new Error(data.error);
  return data;
}
function validateNewUser(values) {
  if (!values.display_name) return 'نام نمایشی را وارد کن.';
  if (!/^[a-z0-9][a-z0-9._-]{2,31}$/.test(values.username)) {
    return 'نام کاربری باید ۳ تا ۳۲ نویسه و فقط شامل حروف انگلیسی کوچک، عدد، نقطه، خط تیره یا زیرخط باشد.';
  }
  if (values.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.email)) return 'ایمیل معتبر نیست.';
  if (!values.password || values.password.length < 10) return 'رمز موقت باید دست‌کم ۱۰ نویسه باشد.';
  if (values.password !== values.password_confirm) return 'رمز موقت و تکرار آن یکی نیستند.';
  if (!['viewer','contributor','branch_editor','admin'].includes(values.role)) return 'نقش انتخاب‌شده معتبر نیست.';
  if (values.role === 'branch_editor' && !values.branch_root_person_id) {
    return 'برای ویرایشگر شاخه، شخص شروع شاخه را از فهرست جست‌وجو انتخاب کن.';
  }
  if (profiles.some(profile => profile.username?.toLowerCase() === values.username)) {
    return 'این نام کاربری قبلاً استفاده شده است.';
  }
  return '';
}
function updateNewUserRoleUi() {
  const role = $('#newUserRole').value;
  $('#newUserAdminWarning').classList.toggle('hidden', role !== 'admin');
  $('#newUserBranchField').style.opacity = role === 'branch_editor' ? '1' : '.72';
}
$('#newUserRole').addEventListener('change', updateNewUserRoleUi);
$('#addUserForm').addEventListener('submit', async event => {
  event.preventDefault();
  const form = event.target;
  const message = $('#addUserMessage');
  message.className = 'ok';
  if (currentProfile?.role !== 'admin' || !currentProfile.is_active) {
    message.textContent = 'فقط مدیر فعال می‌تواند کاربر بسازد.';
    message.className = 'error';
    return;
  }
  const data = new FormData(form);
  const values = {
    action: 'create_user',
    display_name: String(data.get('display_name') || '').trim(),
    username: String(data.get('username') || '').trim().toLowerCase(),
    email: String(data.get('email') || '').trim().toLowerCase() || null,
    password: String(data.get('password') || ''),
    password_confirm: String(data.get('password_confirm') || ''),
    role: String(data.get('role') || 'viewer'),
    person_id: String(data.get('person_id') || '') || null,
    branch_root_person_id: String(data.get('branch_root_person_id') || '') || null
  };
  const validationError = validateNewUser(values);
  if (validationError) {
    message.textContent = validationError;
    message.className = 'error';
    return;
  }
  if (values.role === 'admin' && !confirm('این کاربر مدیر کل می‌شود و به همه‌چیز دسترسی خواهد داشت. مطمئنی؟')) return;

  const clearPasswords = () => {
    form.elements.password.value = '';
    form.elements.password_confirm.value = '';
  };
  if (demoMode) {
    profiles = [...profiles, {
      id: `demo-user-${Date.now()}`, username: values.username,
      display_name: values.display_name, role: values.role,
      person_id: values.person_id, branch_root_person_id: values.branch_root_person_id,
      is_active: true
    }];
    clearPasswords();
    message.textContent = 'در حالت نمایش، ساخت کاربر فقط شبیه‌سازی شد؛ رمز ذخیره یا فرستاده نشد و حساب واقعی ساخته نشد.';
    renderUsers();
    $('#statUsers').textContent = faNumber(profiles.length);
    return;
  }

  $('#addUserBtn').disabled = true;
  message.textContent = 'در حال ساخت کاربر...';
  try {
    const { password_confirm, ...payload } = values;
    const result = await invokeAdminUserFunction(payload);
    clearPasswords();
    form.reset();
    form.elements.role.value = 'viewer';
    setComboValue($('#newUserPersonSelect'), '');
    setComboValue($('#newUserBranchSelect'), '');
    updateNewUserRoleUi();
    await loadData();
    message.textContent = `کاربر ${result?.profile?.username || values.username} با نقش ${roleNames[values.role]} ساخته و فعال شد. رمز موقت را امن به خودش بده.`;
  } catch (error) {
    clearPasswords();
    message.textContent = error.message || 'ساخت کاربر انجام نشد.';
    message.className = 'error';
  } finally {
    $('#addUserBtn').disabled = false;
  }
});

function renderUsers() {
  const body = $('#usersBody');
  const isActiveAdmin = currentProfile?.role === 'admin' && currentProfile.is_active !== false;
  $('#addUserForm').classList.toggle('hidden', !isActiveAdmin);
  updateNewUserRoleUi();
  if (!isActiveAdmin) {
    body.innerHTML = '';
    return;
  }
  body.innerHTML = profiles.map(profile => `<tr data-profile-row="${escapeHtml(profile.id)}">
    <td dir="ltr">${escapeHtml(profile.username)}</td>
    <td><input data-field="display_name" value="${escapeHtml(profile.display_name)}"></td>
    <td><select data-field="role">${Object.entries(roleNames).map(([value,label]) =>
      `<option value="${value}" ${profile.role === value ? 'selected' : ''}>${label}</option>`).join('')}</select></td>
    <td>${profilePersonCombo(profile, 'person_id')}</td>
    <td>${profilePersonCombo(profile, 'branch_root_person_id')}</td>
    <td><input type="checkbox" data-field="is_active" ${profile.is_active ? 'checked' : ''} disabled style="width:auto" aria-label="وضعیت فعال"></td>
    <td><div class="user-actions">
      <button type="button" data-save-profile="${escapeHtml(profile.id)}">ذخیره</button>
      <button type="button" class="secondary" data-reset-password="${escapeHtml(profile.id)}">رمز تازه</button>
      <button type="button" class="secondary" data-toggle-active="${escapeHtml(profile.id)}" ${profile.id === currentProfile.id ? 'disabled title="نمی‌توانی حساب خودت را غیرفعال کنی"' : ''}>${profile.is_active ? 'غیرفعال کردن' : 'فعال کردن'}</button>
    </div></td>
  </tr>`).join('');
  body.querySelectorAll('.profile-combo').forEach(element =>
    setComboItems(element, personComboItems(persons), { emptyLabel: 'بدون شخص' }));
  body.querySelectorAll('[data-save-profile]').forEach(button => {
    button.addEventListener('click', async () => {
      if (demoMode) {
        $('#usersMessage').textContent = 'در حالت نمایش چیزی ذخیره نمی‌شود.';
        return;
      }
      const row = button.closest('[data-profile-row]');
      const value = field => row.querySelector(`[data-field="${field}"]`);
      const payload = {
        display_name: value('display_name').value.trim(),
        role: value('role').value,
        person_id: value('person_id').value || null,
        branch_root_person_id: value('branch_root_person_id').value || null
      };
      if (payload.role === 'branch_editor' && !payload.branch_root_person_id) {
        $('#usersMessage').textContent = 'برای ویرایشگر شاخه باید شخص شروع شاخه انتخاب شود.';
        return;
      }
      if (payload.role === 'admin' && button.dataset.saveProfile !== currentProfile.id &&
          profiles.find(profile => profile.id === button.dataset.saveProfile)?.role !== 'admin' &&
          !confirm('این کاربر مدیر کل می‌شود و به همه‌چیز دسترسی خواهد داشت. مطمئنی؟')) return;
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
  body.querySelectorAll('[data-reset-password]').forEach(button => {
    button.addEventListener('click', async () => {
      const profile = profiles.find(item => item.id === button.dataset.resetPassword);
      if (demoMode) {
        $('#usersMessage').textContent = 'در حالت نمایش رمز واقعی تغییر نمی‌کند.';
        return;
      }
      const password = prompt(`رمز موقت تازه برای ${profile?.username || 'کاربر'} را وارد کن (دست‌کم ۱۰ نویسه):`);
      if (password === null) return;
      const confirmation = prompt('رمز موقت تازه را دوباره وارد کن:');
      if (confirmation === null) return;
      if (password.length < 10 || password !== confirmation) {
        $('#usersMessage').textContent = 'رمز باید دست‌کم ۱۰ نویسه باشد و هر دو بار یکسان وارد شود.';
        return;
      }
      try {
        await invokeAdminUserFunction({ action: 'reset_password', user_id: profile.id, password });
        $('#usersMessage').textContent = `رمز ${profile.username} عوض شد؛ رمز تازه را امن به خودش بده.`;
      } catch (error) {
        $('#usersMessage').textContent = error.message;
      }
    });
  });
  body.querySelectorAll('[data-toggle-active]').forEach(button => {
    button.addEventListener('click', async () => {
      const profile = profiles.find(item => item.id === button.dataset.toggleActive);
      if (!profile || profile.id === currentProfile.id) return;
      if (demoMode) {
        profile.is_active = !profile.is_active;
        renderUsers();
        return;
      }
      const nextActive = !profile.is_active;
      if (!confirm(nextActive ? `حساب ${profile.username} فعال شود؟` : `حساب ${profile.username} غیرفعال شود؟`)) return;
      try {
        await invokeAdminUserFunction({ action: 'set_active', user_id: profile.id, is_active: nextActive });
        $('#usersMessage').textContent = nextActive ? 'حساب فعال شد.' : 'حساب غیرفعال شد.';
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
