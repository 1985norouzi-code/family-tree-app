(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.FamilyKinship = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const clean = value => String(value ?? '').trim();
  const fullName = person => person
    ? `${clean(person.first_name)} ${clean(person.last_name)}`.trim() || 'بدون نام'
    : '—';
  const genderOf = person => person?.gender === 'M' || person?.gender === 'F' ? person.gender : 'U';

  function buildKinshipGraph(context = {}) {
    const persons = (context.persons || []).filter(person => person && !person.deleted_at);
    const families = (context.families || []).filter(family => family && !family.deleted_at);
    const links = context.familyChildren || [];
    const byId = new Map(persons.map(person => [person.id, person]));
    const parentsByChild = new Map();
    const childrenByParent = new Map();
    const spousesByPerson = new Map();
    const adjacency = new Map(persons.map(person => [person.id, []]));

    const addToMapList = (map, key, value) => {
      if (!map.has(key)) map.set(key, []);
      if (!map.get(key).some(item => item.id === value.id && item.relation === value.relation)) {
        map.get(key).push(value);
      }
    };
    const edgeWeight = (kind, relation) => {
      if (kind === 'spouse') return 1.05;
      return { biological: 1, adoptive: 1.15, step: 1.35, foster: 1.5 }[relation] || 1.2;
    };
    const addEdge = (fromId, toId, kind, relation = 'biological') => {
      if (!byId.has(fromId) || !byId.has(toId) || fromId === toId) return;
      const edge = { fromId, toId, kind, relation, weight: edgeWeight(kind, relation) };
      const list = adjacency.get(fromId);
      const existingIndex = list.findIndex(item => item.toId === toId && item.kind === kind);
      if (existingIndex >= 0) {
        if (edge.weight < list[existingIndex].weight) list[existingIndex] = edge;
      } else {
        list.push(edge);
      }
    };

    for (const family of families) {
      const partners = [family.partner1_id, family.partner2_id].filter(id => id && byId.has(id));
      if (partners.length === 2 && partners[0] !== partners[1]) {
        addToMapList(spousesByPerson, partners[0], { id: partners[1], relation: 'spouse' });
        addToMapList(spousesByPerson, partners[1], { id: partners[0], relation: 'spouse' });
        addEdge(partners[0], partners[1], 'spouse', 'spouse');
        addEdge(partners[1], partners[0], 'spouse', 'spouse');
      }
    }

    for (const link of links) {
      const family = families.find(item => item.id === link.family_id);
      if (!family || !byId.has(link.child_id)) continue;
      const parentSpecs = [
        { id: family.partner1_id, relation: link.relation_to_partner1 || 'biological' },
        { id: family.partner2_id, relation: link.relation_to_partner2 || 'biological' }
      ];
      for (const spec of parentSpecs) {
        if (!spec.id || !byId.has(spec.id)) continue;
        addToMapList(parentsByChild, link.child_id, spec);
        addToMapList(childrenByParent, spec.id, { id: link.child_id, relation: spec.relation });
        addEdge(link.child_id, spec.id, 'parent', spec.relation);
        addEdge(spec.id, link.child_id, 'child', spec.relation);
      }
    }

    for (const list of adjacency.values()) {
      list.sort((a, b) =>
        a.weight - b.weight ||
        ({ parent: 0, child: 1, spouse: 2 }[a.kind] - { parent: 0, child: 1, spouse: 2 }[b.kind]) ||
        fullName(byId.get(a.toId)).localeCompare(fullName(byId.get(b.toId)), 'fa'));
    }

    return { persons, families, links, byId, parentsByChild, childrenByParent, spousesByPerson, adjacency };
  }

  function shortestPaths(graph, egoId) {
    const result = new Map();
    if (!graph.byId.has(egoId)) return result;
    const best = new Map([[egoId, { cost: 0, hops: 0, path: [] }]]);
    const queue = [{ id: egoId, cost: 0, hops: 0, path: [] }];
    const patternRank = path => path.reduce((sum, step) =>
      sum + ({ parent: 0, child: 1, spouse: 3 }[step.kind] || 2), 0);

    while (queue.length) {
      queue.sort((a, b) =>
        a.cost - b.cost || a.hops - b.hops || patternRank(a.path) - patternRank(b.path));
      const current = queue.shift();
      const known = best.get(current.id);
      if (!known || current.cost > known.cost + 1e-9 ||
          (Math.abs(current.cost - known.cost) < 1e-9 && current.hops > known.hops)) continue;
      result.set(current.id, current.path);
      for (const edge of graph.adjacency.get(current.id) || []) {
        if (current.path.some(step => step.fromId === edge.toId || step.toId === edge.toId)) continue;
        const next = {
          id: edge.toId,
          cost: current.cost + edge.weight,
          hops: current.hops + 1,
          path: [...current.path, {
            fromId: edge.fromId,
            toId: edge.toId,
            kind: edge.kind,
            relation: edge.relation
          }]
        };
        const previous = best.get(edge.toId);
        if (!previous || next.cost < previous.cost - 1e-9 ||
            (Math.abs(next.cost - previous.cost) < 1e-9 &&
             (next.hops < previous.hops ||
              (next.hops === previous.hops && patternRank(next.path) < patternRank(previous.path))))) {
          best.set(edge.toId, next);
          queue.push(next);
        }
      }
    }
    return result;
  }

  const byGender = (person, male, female, neutral) =>
    genderOf(person) === 'M' ? male : genderOf(person) === 'F' ? female : neutral;

  function parentWord(person, relation = 'biological') {
    if (relation === 'step') return byGender(person, 'ناپدری', 'نامادری', 'والد ناتنی');
    if (relation === 'adoptive') return byGender(person, 'پدرخوانده', 'مادرخوانده', 'والد خوانده');
    if (relation === 'foster') return byGender(person, 'پدر سرپرست', 'مادر سرپرست', 'سرپرست');
    return byGender(person, 'پدر', 'مادر', 'والد');
  }

  function childWord(person, relation = 'biological') {
    if (relation === 'step') return byGender(person, 'ناپسری', 'نادختری', 'فرزند ناتنی');
    if (relation === 'adoptive') return byGender(person, 'پسرخوانده', 'دخترخوانده', 'فرزندخوانده');
    if (relation === 'foster') return byGender(person, 'پسر تحت سرپرستی', 'دختر تحت سرپرستی', 'فرزند تحت سرپرستی');
    return byGender(person, 'پسر', 'دختر', 'فرزند');
  }

  function siblingWord(person, qualifier = '') {
    const base = byGender(person, 'برادر', 'خواهر', 'خواهر/برادر');
    if (qualifier === 'half') return `${base} ناتنی`;
    if (qualifier === 'step') return byGender(person, 'نابرادری', 'ناخواهری', 'خواهر/برادر ناتنی');
    if (qualifier === 'adoptive') return byGender(person, 'برادرخوانده', 'خواهرخوانده', 'خواهر/برادر خوانده');
    if (qualifier === 'foster') return `${base} سرپرستی`;
    return base;
  }

  function spouseWord(person) {
    return byGender(person, 'شوهر', 'زن', 'همسر');
  }

  function stepNoun(step, graph) {
    const target = graph.byId.get(step.toId);
    if (step.kind === 'parent') return parentWord(target, step.relation);
    if (step.kind === 'child') return childWord(target, step.relation);
    return spouseWord(target);
  }

  function possessive(label, owner) {
    const text = clean(label);
    if (!text) return owner;
    if (text.endsWith('ه')) return `${text}‌ی ${owner}`;
    if (/[او]$/.test(text)) return `${text}ی ${owner}`;
    return `${text} ${owner}`;
  }

  function descriptivePathLabel(path, graph) {
    if (!path.length) return 'خود شما';
    const nouns = path.map(step => stepNoun(step, graph));
    let label = nouns[nouns.length - 1];
    for (let index = nouns.length - 2; index >= 0; index--) {
      label = possessive(label, nouns[index]);
    }
    return possessive(label, 'شما').replace(/ شما$/, '');
  }

  function siblingQualifier(graph, firstId, secondId, path) {
    const firstParents = graph.parentsByChild.get(firstId) || [];
    const secondParents = graph.parentsByChild.get(secondId) || [];
    const shared = firstParents.filter(parent =>
      secondParents.some(other => other.id === parent.id));
    const sharedBiological = shared.filter(parent => {
      const other = secondParents.find(item => item.id === parent.id);
      return parent.relation === 'biological' && other?.relation === 'biological';
    });
    const pathRelations = path.map(step => step.relation);
    if (sharedBiological.length >= 2) return '';
    if (sharedBiological.length === 1) return 'half';
    if (shared.some(parent => parent.relation === 'adoptive') || pathRelations.includes('adoptive')) return 'adoptive';
    if (shared.some(parent => parent.relation === 'foster') || pathRelations.includes('foster')) return 'foster';
    if (shared.length || pathRelations.includes('step')) return 'step';
    return '';
  }

  function relationQualifier(path) {
    const relations = path.map(step => step.relation);
    if (relations.includes('step')) return 'ناتنی';
    if (relations.includes('adoptive')) return 'خوانده';
    if (relations.includes('foster')) return 'سرپرستی';
    return '';
  }

  function appendQualifier(label, path) {
    const qualifier = relationQualifier(path);
    if (!qualifier || label.includes(qualifier) || label.includes('ناپ') || label.includes('نامادری')) return label;
    return `${label} ${qualifier}`;
  }

  function ancestorLabel(path, graph) {
    const target = graph.byId.get(path[path.length - 1].toId);
    const firstParent = graph.byId.get(path[0].toId);
    if (path.length === 1) return parentWord(target, path[0].relation);
    const side = genderOf(firstParent) === 'M' ? 'پدری' : genderOf(firstParent) === 'F' ? 'مادری' : '';
    if (path.length === 2) {
      const base = byGender(target, 'پدربزرگ', 'مادربزرگ', 'پدر/مادربزرگ');
      return appendQualifier(side ? `${base} ${side}` : base, path);
    }
    if (path.length === 3) {
      const base = byGender(target, 'جدّ پدری', 'جدّه‌ی پدری', 'جدّ');
      const maternalBase = byGender(target, 'جدّ مادری', 'جدّه‌ی مادری', 'جدّ');
      return appendQualifier(side === 'مادری' ? maternalBase : side === 'پدری' ? base : descriptivePathLabel(path, graph), path);
    }
    return descriptivePathLabel(path, graph);
  }

  function descendantLabel(path, graph) {
    const target = graph.byId.get(path[path.length - 1].toId);
    const firstChild = graph.byId.get(path[0].toId);
    if (path.length === 1) return childWord(target, path[0].relation);
    const line = genderOf(firstChild) === 'M' ? 'پسری' : genderOf(firstChild) === 'F' ? 'دختری' : '';
    if (path.length === 2) return appendQualifier(line ? `نوه‌ی ${line}` : 'نوه', path);
    if (path.length === 3) return appendQualifier(line ? `نتیجه‌ی ${line}` : 'نتیجه', path);
    if (path.length === 4) return appendQualifier(line ? `نبیره‌ی ${line}` : 'نبیره', path);
    return descriptivePathLabel(path, graph);
  }

  function uncleAuntWord(sideParent, target) {
    if (genderOf(sideParent) === 'M') return byGender(target, 'عمو', 'عمه', 'عمو/عمه');
    if (genderOf(sideParent) === 'F') return byGender(target, 'دایی', 'خاله', 'دایی/خاله');
    return byGender(target, 'عمو/دایی', 'عمه/خاله', 'عمو/عمه/دایی/خاله');
  }

  function cousinWord(uncleAunt, target) {
    const noun = genderOf(uncleAunt) === 'M'
      ? (uncleAunt._kinshipSide === 'maternal' ? 'دایی' : 'عمو')
      : genderOf(uncleAunt) === 'F'
        ? (uncleAunt._kinshipSide === 'maternal' ? 'خاله' : 'عمه')
        : (uncleAunt._kinshipSide === 'maternal' ? 'دایی/خاله' : 'عمو/عمه');
    const prefix = byGender(target, 'پسر', 'دختر', 'فرزند');
    return `${prefix}${noun}`;
  }

  function bloodLabel(egoId, path, graph) {
    const pattern = path.map(step => step.kind === 'parent' ? 'P' : 'C').join('');
    const up = (pattern.match(/^P+/) || [''])[0].length;
    const down = path.length - up;
    if (!pattern.includes('PC') && up && down) return descriptivePathLabel(path, graph);
    if (down === 0) return ancestorLabel(path, graph);
    if (up === 0) return descendantLabel(path, graph);

    const target = graph.byId.get(path[path.length - 1].toId);
    const firstParent = graph.byId.get(path[0].toId);

    if (up === 1 && down === 1) {
      return siblingWord(target, siblingQualifier(graph, egoId, target.id, path));
    }

    if (up === 1 && down >= 2) {
      const sibling = graph.byId.get(path[1].toId);
      const qualifier = siblingQualifier(graph, egoId, sibling.id, path.slice(0, 2));
      const base = genderOf(sibling) === 'M'
        ? 'برادرزاده'
        : genderOf(sibling) === 'F' ? 'خواهرزاده' : 'خواهر/برادرزاده';
      const qualifiedBase = qualifier === 'half' ? `${base} ناتنی`
        : qualifier === 'step' ? `${base} ناتنی`
        : qualifier === 'adoptive' ? `${base} خوانده`
        : qualifier === 'foster' ? `${base} سرپرستی` : base;
      if (down === 2) return appendQualifier(qualifiedBase, path.slice(2));
      const siblingName = genderOf(sibling) === 'M' ? 'برادر' : genderOf(sibling) === 'F' ? 'خواهر' : 'خواهر/برادر';
      if (down === 3) return appendQualifier(`نوه‌ی ${siblingName}`, path);
      return descriptivePathLabel(path, graph);
    }

    if (up >= 2 && down === 1) {
      if (up === 2) {
        const qualifier = siblingQualifier(graph, firstParent.id, target.id, path.slice(1));
        const base = uncleAuntWord(firstParent, target);
        return qualifier ? `${base} ${qualifier === 'adoptive' ? 'خوانده' : qualifier === 'foster' ? 'سرپرستی' : 'ناتنی'}` : appendQualifier(base, path);
      }
      if (up === 3) {
        const grandparent = graph.byId.get(path[1].toId);
        const base = uncleAuntWord(grandparent, target);
        return appendQualifier(possessive(base, parentWord(firstParent, path[0].relation)), path);
      }
      return descriptivePathLabel(path, graph);
    }

    if (up === 2 && down === 2) {
      const uncleAunt = { ...graph.byId.get(path[2].toId) };
      uncleAunt._kinshipSide = genderOf(firstParent) === 'F' ? 'maternal' : 'paternal';
      const qualifier = siblingQualifier(graph, firstParent.id, uncleAunt.id, path.slice(1, 3));
      const base = genderOf(firstParent) === 'U' && genderOf(uncleAunt) === 'U'
        ? 'فرزند عمو/عمه/دایی/خاله'
        : cousinWord(uncleAunt, target);
      return qualifier ? `${base} ${qualifier === 'adoptive' ? 'خوانده' : qualifier === 'foster' ? 'سرپرستی' : 'ناتنی'}` : appendQualifier(base, path);
    }

    if (up === 2 && down > 2) {
      const cousinPath = path.slice(0, 4);
      const cousin = bloodLabel(egoId, cousinPath, graph);
      if (down === 3) return appendQualifier(possessive('فرزند', cousin), path.slice(4));
      if (down === 4) return appendQualifier(possessive('نوه', cousin), path.slice(4));
      return descriptivePathLabel(path, graph);
    }

    if (up > 2 && down === 2) {
      const parentId = path[0].toId;
      const subLabel = bloodLabel(parentId, path.slice(1), graph);
      return appendQualifier(possessive(subLabel, parentWord(firstParent, path[0].relation)), path.slice(0, 1));
    }

    if (up === 3 && down === 3) {
      return `خویشاوند هم‌نسل (${descriptivePathLabel(path, graph)})`;
    }

    return descriptivePathLabel(path, graph);
  }

  function spouseSideLabel(ego, path, graph) {
    const target = graph.byId.get(path[path.length - 1].toId);
    const spouse = graph.byId.get(path[0].toId);
    const rest = path.slice(1);
    const pattern = rest.map(step => ({ parent: 'P', child: 'C', spouse: 'S' }[step.kind])).join('');

    if (pattern === 'P') {
      const relation = rest[0].relation;
      if (relation !== 'biological') return possessive(parentWord(target, relation), 'همسر');
      if (genderOf(ego) === 'M' && genderOf(spouse) === 'F') {
        return byGender(target, 'پدرخانوم', 'مادرخانوم', 'والد خانوم');
      }
      if (genderOf(ego) === 'F' && genderOf(spouse) === 'M') {
        return byGender(target, 'پدرشوهر', 'مادرشوهر', 'والد شوهر');
      }
      return byGender(target, 'پدر همسر', 'مادر همسر', 'والد همسر');
    }

    if (pattern === 'PP') {
      const grandparent = ancestorLabel(rest, graph);
      if (genderOf(ego) === 'M' && genderOf(spouse) === 'F') return possessive(grandparent, 'خانوم');
      if (genderOf(ego) === 'F' && genderOf(spouse) === 'M') return possessive(grandparent, 'شوهر');
      return possessive(grandparent, 'همسر');
    }

    if (pattern === 'PC') {
      if (genderOf(ego) === 'M' && genderOf(spouse) === 'F') {
        return byGender(target, 'برادرخانوم', 'خواهرخانوم', 'خواهر/برادر خانوم');
      }
      if (genderOf(ego) === 'F' && genderOf(spouse) === 'M') {
        return byGender(target, 'برادرشوهر', 'خواهرشوهر', 'خواهر/برادر شوهر');
      }
      return byGender(target, 'برادر همسر', 'خواهر همسر', 'خواهر/برادر همسر');
    }

    if (pattern === 'PCS') {
      const spouseSibling = graph.byId.get(rest[1].toId);
      if (genderOf(ego) === 'M' && genderOf(spouseSibling) === 'F') return 'باجناق';
      if (genderOf(ego) === 'F' && genderOf(spouseSibling) === 'M') return 'جاری';
      return descriptivePathLabel(path, graph);
    }

    if (pattern === 'C') {
      if (rest[0].relation === 'biological') return childWord(target, 'step');
      return possessive(childWord(target, rest[0].relation), 'همسر');
    }

    if (!pattern.includes('S')) {
      const subLabel = labelForPath(spouse.id, rest, graph);
      return possessive(subLabel, 'همسر');
    }

    return descriptivePathLabel(path, graph);
  }

  function endingSpouseLabel(egoId, path, graph) {
    const target = graph.byId.get(path[path.length - 1].toId);
    const beforeSpouse = path.slice(0, -1);
    const pattern = beforeSpouse.map(step => ({ parent: 'P', child: 'C', spouse: 'S' }[step.kind])).join('');
    const relative = graph.byId.get(beforeSpouse[beforeSpouse.length - 1]?.toId);

    if (pattern === 'P') return parentWord(target, 'step');
    if (pattern === 'C') {
      if (genderOf(relative) === 'M' && genderOf(target) === 'F') return 'عروس';
      if (genderOf(relative) === 'F' && genderOf(target) === 'M') return 'داماد';
      return 'همسر فرزند';
    }
    if (pattern === 'PC') {
      if (genderOf(relative) === 'M' && genderOf(target) === 'F') return 'زن‌برادر';
      if (genderOf(relative) === 'F' && genderOf(target) === 'M') return 'شوهرخواهر';
      return possessive('همسر', siblingWord(relative));
    }
    if (!pattern.includes('S')) {
      const subLabel = labelForPath(egoId, beforeSpouse, graph);
      return possessive('همسر', subLabel);
    }
    return descriptivePathLabel(path, graph);
  }

  function labelForPath(egoId, path, graph) {
    if (!path.length) return 'خود شما';
    const ego = graph.byId.get(egoId);
    const target = graph.byId.get(path[path.length - 1].toId);
    const pattern = path.map(step => ({ parent: 'P', child: 'C', spouse: 'S' }[step.kind])).join('');

    if (pattern === 'S') return 'همسر';
    if (pattern === 'PSC') return siblingWord(target, 'step');
    if (pattern === 'PSCC') {
      const stepSibling = graph.byId.get(path[2].toId);
      const base = genderOf(stepSibling) === 'M' ? 'برادرزاده' : genderOf(stepSibling) === 'F' ? 'خواهرزاده' : 'خواهر/برادرزاده';
      return `${base} ناتنی`;
    }
    if (pattern.startsWith('S')) return spouseSideLabel(ego, path, graph);
    if (pattern.endsWith('S')) return endingSpouseLabel(egoId, path, graph);
    if (!pattern.includes('S')) return bloodLabel(egoId, path, graph);
    return descriptivePathLabel(path, graph);
  }

  function reversePath(path) {
    return [...path].reverse().map(step => ({
      fromId: step.toId,
      toId: step.fromId,
      kind: step.kind === 'parent' ? 'child' : step.kind === 'child' ? 'parent' : 'spouse',
      relation: step.relation
    }));
  }

  function resultForPath(graph, egoId, targetId, path) {
    const ego = graph.byId.get(egoId);
    const target = graph.byId.get(targetId);
    if (!ego || !target) {
      return {
        found: false, egoId, targetId, label: '', sentence: 'شخص مبنا یا شخص انتخاب‌شده در درخت پیدا نشد.',
        reverseLabel: '', reverseSentence: '', path: [], chain: [], pattern: ''
      };
    }
    if (!path) {
      return {
        found: false, egoId, targetId, label: 'رابطه‌ای پیدا نشد',
        sentence: `با اطلاعات فعلی درخت، رابطه‌ای بین شما و ${fullName(target)} پیدا نشد؛ شاید یک پیوند والد، فرزند یا همسر ثبت نشده باشد.`,
        reverseLabel: '', reverseSentence: '', path: [], chain: [], pattern: ''
      };
    }
    const label = labelForPath(egoId, path, graph);
    const reversed = reversePath(path);
    const reverseLabel = labelForPath(targetId, reversed, graph);
    const chain = [{
      personId: egoId,
      label: 'شما',
      stepKind: null,
      relation: null
    }];
    for (let index = 0; index < path.length; index++) {
      const prefix = path.slice(0, index + 1);
      let prefixLabel = labelForPath(egoId, prefix, graph);
      if (prefixLabel.length > 42) prefixLabel = stepNoun(path[index], graph);
      chain.push({
        personId: path[index].toId,
        label: prefixLabel,
        stepKind: path[index].kind,
        relation: path[index].relation
      });
    }
    const sentence = egoId === targetId
      ? 'این خود شما هستید.'
      : `${fullName(target)}، ${label} توست.`;
    const reverseSentence = egoId === targetId
      ? 'این خود شما هستید.'
      : `شما، ${reverseLabel} او هستید.`;
    return {
      found: true,
      egoId,
      targetId,
      label,
      sentence,
      reverseLabel,
      reverseSentence,
      path,
      chain,
      pattern: path.map(step => ({ parent: 'P', child: 'C', spouse: 'S' }[step.kind])).join(''),
      descriptive: label === descriptivePathLabel(path, graph)
    };
  }

  function calculateKinshipMap(context, egoId) {
    const graph = context?.adjacency ? context : buildKinshipGraph(context);
    const paths = shortestPaths(graph, egoId);
    const results = new Map();
    for (const person of graph.persons) {
      results.set(person.id, resultForPath(graph, egoId, person.id, paths.get(person.id) || null));
    }
    return results;
  }

  function calculateKinship(context, egoId, targetId) {
    const graph = context?.adjacency ? context : buildKinshipGraph(context);
    if (!graph.byId.has(egoId) || !graph.byId.has(targetId)) {
      return resultForPath(graph, egoId, targetId, null);
    }
    const paths = shortestPaths(graph, egoId);
    return resultForPath(graph, egoId, targetId, paths.get(targetId) || null);
  }

  return {
    buildKinshipGraph,
    calculateKinship,
    calculateKinshipMap,
    labelForPath,
    reversePath
  };
});
