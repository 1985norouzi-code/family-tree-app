(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.FamilyUi = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const clean = value => String(value ?? '').trim();
  const fullName = person => person ? `${clean(person.first_name)} ${clean(person.last_name)}`.trim() || 'بدون نام' : '—';
  const birthDate = person => clean(person?.birth_date_persian) || clean(person?.birth_date_text) || clean(person?.birth_date);
  const deathDate = person => clean(person?.death_date_persian) || clean(person?.death_date_text) || clean(person?.death_date);

  function normalizeSearch(value) {
    return clean(value)
      .replace(/[۰-۹]/g, ch => '۰۱۲۳۴۵۶۷۸۹'.indexOf(ch))
      .replace(/[٠-٩]/g, ch => '٠١٢٣٤٥٦٧٨٩'.indexOf(ch))
      .replace(/ي/g, 'ی').replace(/ك/g, 'ک').replace(/ة/g, 'ه')
      .replace(/[\u200c\u200d]/g, ' ')
      .replace(/[ًٌٍَُِّْٰ]/g, '')
      .toLowerCase().replace(/\s+/g, ' ');
  }

  function relationContext(person, context = {}) {
    const persons = context.persons || [];
    const families = context.families || [];
    const links = context.familyChildren || [];
    const byId = new Map(persons.map(item => [item.id, item]));
    const parents = [];
    const spouses = [];
    for (const link of links.filter(item => item.child_id === person.id)) {
      const family = families.find(item => item.id === link.family_id);
      if (!family) continue;
      for (const id of [family.partner1_id, family.partner2_id]) {
        const parent = byId.get(id);
        if (parent && !parents.some(item => item.id === parent.id)) parents.push(parent);
      }
    }
    for (const family of families) {
      if (family.partner1_id !== person.id && family.partner2_id !== person.id) continue;
      const spouse = byId.get(family.partner1_id === person.id ? family.partner2_id : family.partner1_id);
      if (spouse && !spouses.some(item => item.id === spouse.id)) spouses.push(spouse);
    }
    return { parents, spouses };
  }

  function shortPersonRef(person) {
    if (!person) return '';
    const birth = birthDate(person);
    return birth ? `${fullName(person)} (تولد ${birth})` : fullName(person);
  }

  function personLabel(person, context = {}) {
    if (!person) return '—';
    const parts = [];
    const birth = birthDate(person);
    const death = deathDate(person);
    parts.push(birth ? `تولد ${birth}` : 'تولد نامشخص');
    if (death) parts.push(`فوت ${death}`);
    if (!birth) {
      const { parents, spouses } = relationContext(person, context);
      if (parents.length) parts.push(`فرزند ${parents.slice(0, 2).map(shortPersonRef).join(' و ')}`);
      else if (spouses.length) parts.push(`همسر ${shortPersonRef(spouses[0])}`);
      else if (clean(person.birth_place)) parts.push(clean(person.birth_place));
    } else if (clean(person.birth_place) && context.includePlace) {
      parts.push(clean(person.birth_place));
    }
    return `${fullName(person)} — ${parts.join('؛ ')}`;
  }

  function personSearchText(person, context = {}) {
    const { parents, spouses } = relationContext(person, context);
    return normalizeSearch([
      fullName(person), birthDate(person), person.birth_date, person.birth_date_persian,
      deathDate(person), person.death_date, person.birth_place, person.death_place, person.note,
      ...parents.map(item => `${fullName(item)} ${birthDate(item)}`),
      ...spouses.map(item => `${fullName(item)} ${birthDate(item)}`)
    ].filter(Boolean).join(' '));
  }

  function filterPeople(list, query, context = {}) {
    const tokens = normalizeSearch(query).split(' ').filter(Boolean);
    const sorted = [...list].sort((a, b) =>
      fullName(a).localeCompare(fullName(b), 'fa') ||
      normalizeSearch(birthDate(a)).localeCompare(normalizeSearch(birthDate(b))) ||
      String(a.id).localeCompare(String(b.id)));
    if (!tokens.length) return sorted;
    return sorted
      .map(person => {
        const haystack = personSearchText(person, context);
        if (!tokens.every(token => haystack.includes(token))) return null;
        const own = normalizeSearch([
          fullName(person), birthDate(person), person.birth_date, deathDate(person),
          person.birth_place, person.death_place
        ].filter(Boolean).join(' '));
        const score = tokens.reduce((sum, token) => sum + (own.includes(token) ? 3 : 1), 0);
        return { person, score };
      })
      .filter(Boolean)
      .sort((a, b) => b.score - a.score)
      .map(item => item.person);
  }

  function buildTreeModel({ persons = [], families = [], familyChildren = [] }, options = {}) {
    const defaultDepth = options.defaultDepth ?? 2;
    const expanded = new Set(options.expandedKeys || []);
    const collapsed = new Set(options.collapsedKeys || []);
    const expandAll = Boolean(options.expandAll);
    const byId = new Map(persons.map(person => [person.id, person]));
    const childIdsByFamily = new Map();
    const parentIdsByChild = new Map();
    for (const link of familyChildren) {
      if (!byId.has(link.child_id)) continue;
      if (!childIdsByFamily.has(link.family_id)) childIdsByFamily.set(link.family_id, []);
      if (!childIdsByFamily.get(link.family_id).includes(link.child_id)) {
        childIdsByFamily.get(link.family_id).push(link.child_id);
      }
      const family = families.find(item => item.id === link.family_id);
      if (!family) continue;
      if (!parentIdsByChild.has(link.child_id)) parentIdsByChild.set(link.child_id, new Set());
      for (const id of [family.partner1_id, family.partner2_id]) {
        if (id && byId.has(id)) parentIdsByChild.get(link.child_id).add(id);
      }
    }
    const familiesOf = personId => families.filter(family =>
      family.partner1_id === personId || family.partner2_id === personId);
    const spouseIdsOf = personId => [...new Set(familiesOf(personId)
      .map(family => family.partner1_id === personId ? family.partner2_id : family.partner1_id)
      .filter(id => id && byId.has(id)))];
    const relationTypesFor = (familyId, childId) => {
      const link = familyChildren.find(item => item.family_id === familyId && item.child_id === childId);
      if (!link) return [];
      return [...new Set([link.relation_to_partner1, link.relation_to_partner2]
        .filter(value => value && value !== 'biological'))];
    };
    const childGroupsOf = personId => familiesOf(personId).map(family => ({
      familyId: family.id,
      spouseId: family.partner1_id === personId ? family.partner2_id : family.partner1_id,
      childIds: [...(childIdsByFamily.get(family.id) || [])]
    })).filter(group => group.childIds.length);
    const hasChildren = personId => childGroupsOf(personId).length > 0;

    const noParents = persons.filter(person => !parentIdsByChild.get(person.id)?.size);
    const rootCandidates = noParents.filter(person => {
      const spouses = spouseIdsOf(person.id);
      // A spouse who married into a rooted family is shown beside that partner, not as a second root.
      if (spouses.some(id => parentIdsByChild.get(id)?.size)) return false;
      // For a founding couple, keep one root and show the other as spouse.
      return !spouses.some(id => {
        const spouse = byId.get(id);
        return spouse && !parentIdsByChild.get(id)?.size &&
          (hasChildren(id) || hasChildren(person.id)) &&
          String(id) < String(person.id);
      });
    });
    const roots = (rootCandidates.length ? rootCandidates : persons.slice(0, 1))
      .sort((a, b) => Number(hasChildren(b.id)) - Number(hasChildren(a.id)) ||
        fullName(a).localeCompare(fullName(b), 'fa'));

    const rendered = new Set();
    const expandableKeys = new Set();
    function buildNode(personId, depth, path, relationTypes = []) {
      const person = byId.get(personId);
      const groups = childGroupsOf(personId);
      const childCount = new Set(groups.flatMap(group => group.childIds)).size;
      const cycle = path.has(personId);
      const duplicate = !cycle && rendered.has(personId);
      if (childCount && !cycle && !duplicate) expandableKeys.add(personId);
      const isCollapsed = childCount > 0 && !cycle && !duplicate &&
        (collapsed.has(personId) || (!expandAll && !expanded.has(personId) && depth >= defaultDepth));
      const node = {
        key: personId, personId, depth, spouseIds: spouseIdsOf(personId),
        childCount, hasChildren: childCount > 0, collapsed: isCollapsed,
        duplicate, cycle, relationTypes, childGroups: []
      };
      if (cycle || duplicate) return node;
      rendered.add(personId);
      if (!isCollapsed) {
        const nextPath = new Set(path); nextPath.add(personId);
        node.childGroups = groups.map(group => ({
          familyId: group.familyId,
          spouseId: group.spouseId && byId.has(group.spouseId) ? group.spouseId : null,
          children: group.childIds.map(childId => buildNode(childId, depth + 1, nextPath, relationTypesFor(group.familyId, childId)))
        }));
      }
      return node;
    }

    const rootNodes = roots.map(person => buildNode(person.id, 0, new Set()));
    return {
      roots: rootNodes,
      expandableKeys: [...expandableKeys],
      allExpandableKeys: persons.filter(person => hasChildren(person.id)).map(person => person.id)
    };
  }

  return { fullName, birthDate, deathDate, normalizeSearch, personLabel, personSearchText, filterPeople, buildTreeModel };
});
