(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.FamilyGedcom = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const esc = value => String(value ?? '').replace(/@/g, '@@').replace(/\r/g, '').trim();
  const MONTHS = ['JAN','FEB','MAR','APR','MAY','JUN','JUL','AUG','SEP','OCT','NOV','DEC'];

  function gedcomDate(isoDate) {
    if (!isoDate) return '';
    const match = String(isoDate).match(/^(\d{4})(?:-(\d{2}))?(?:-(\d{2}))?/);
    if (!match) return '';
    const [, year, month, day] = match;
    if (month && day) return `${Number(day)} ${MONTHS[Number(month) - 1]} ${year}`;
    if (month) return `${MONTHS[Number(month) - 1]} ${year}`;
    return year;
  }

  function buildGedcom({ persons = [], families = [], familyChildren = [] }) {
    const activePersons = persons.filter(p => !p.deleted_at);
    const activeFamilies = families.filter(f => !f.deleted_at);
    const personIds = new Map(activePersons.map((p, i) => [p.id, `I${i + 1}`]));
    const familyIds = new Map(activeFamilies.map((f, i) => [f.id, `F${i + 1}`]));
    const byId = new Map(activePersons.map(p => [p.id, p]));
    const out = [
      '0 HEAD',
      '1 SOUR NorouzFamilyTree',
      '2 NAME Norouz Family Tree',
      '1 GEDC',
      '2 VERS 5.5.1',
      '2 FORM LINEAGE-LINKED',
      '1 CHAR UTF-8'
    ];

    function pushNote(level, text) {
      const clean = esc(text);
      if (!clean) return;
      clean.split('\n').forEach((line, index) => {
        let rest = line;
        out.push(`${level + (index ? 1 : 0)} ${index ? 'CONT' : 'NOTE'} ${rest.slice(0, 180)}`);
        rest = rest.slice(180);
        while (rest) {
          out.push(`${level + 1} CONC ${rest.slice(0, 180)}`);
          rest = rest.slice(180);
        }
      });
    }

    function pushEvent(tag, gregorian, persian, place, label, force = false) {
      const date = gedcomDate(gregorian);
      if (!force && !date && !persian && !place) return;
      out.push(`1 ${tag}`);
      if (date) out.push(`2 DATE ${date}`);
      if (place) out.push(`2 PLAC ${esc(place)}`);
      if (persian) pushNote(2, `${label} شمسی: ${persian}`);
    }

    for (const person of activePersons) {
      out.push(`0 @${personIds.get(person.id)}@ INDI`);
      const first = esc(person.first_name);
      const last = esc(person.last_name);
      out.push(`1 NAME ${first}${last ? ` /${last}/` : ''}`);
      if (first) out.push(`2 GIVN ${first}`);
      if (last) out.push(`2 SURN ${last}`);
      if (['M', 'F', 'U'].includes(person.gender)) out.push(`1 SEX ${person.gender}`);
      pushEvent('BIRT', person.birth_date, person.birth_date_persian || person.birth_date_text,
        person.birth_place, 'تاریخ تولد');
      if (person.death_date || person.death_date_persian || person.death_date_text || person.death_place || person.is_living === false) {
        pushEvent('DEAT', person.death_date, person.death_date_persian || person.death_date_text,
          person.death_place, 'تاریخ فوت', true);
      }

      for (const link of familyChildren.filter(x => x.child_id === person.id && familyIds.has(x.family_id))) {
        const family = activeFamilies.find(f => f.id === link.family_id);
        out.push(`1 FAMC @${familyIds.get(link.family_id)}@`);
        const relations = [];
        if (family?.partner1_id) relations.push(link.relation_to_partner1);
        if (family?.partner2_id) relations.push(link.relation_to_partner2);
        if (relations.length && relations.every(r => r === 'adoptive')) out.push('2 PEDI adopted');
        else if (relations.length && relations.every(r => r === 'biological')) out.push('2 PEDI birth');
        else if (relations.length && relations.every(r => r === 'foster')) out.push('2 PEDI foster');

        const relationNotes = [
          [family?.partner1_id, link.relation_to_partner1],
          [family?.partner2_id, link.relation_to_partner2]
        ];
        for (const [partnerId, relation] of relationNotes) {
          if (!partnerId || !['step', 'foster'].includes(relation)) continue;
          const partner = byId.get(partnerId);
          const partnerName = partner ? `${partner.first_name || ''} ${partner.last_name || ''}`.trim() : '';
          const label = relation === 'step'
            ? (partner?.gender === 'F' ? 'نامادری' : 'ناپدری')
            : 'سرپرست/والد رضاعی یا موقت';
          pushNote(1, `رابطه با ${partnerName || 'والد ثبت‌شده'}: ${label}`);
        }
      }

      for (const family of activeFamilies) {
        if (family.partner1_id === person.id || family.partner2_id === person.id) {
          out.push(`1 FAMS @${familyIds.get(family.id)}@`);
        }
      }
      if (person.note) pushNote(1, person.note);
    }

    for (const family of activeFamilies) {
      out.push(`0 @${familyIds.get(family.id)}@ FAM`);
      const partners = [family.partner1_id, family.partner2_id].filter(id => personIds.has(id));
      let husband = partners.find(id => byId.get(id)?.gender === 'M');
      let wife = partners.find(id => byId.get(id)?.gender === 'F');
      const rest = partners.filter(id => id !== husband && id !== wife);
      if (!husband && rest.length) husband = rest.shift();
      if (!wife && rest.length) wife = rest.shift();
      if (husband) out.push(`1 HUSB @${personIds.get(husband)}@`);
      if (wife) out.push(`1 WIFE @${personIds.get(wife)}@`);

      const marriageDate = gedcomDate(family.marriage_date);
      if (marriageDate || family.marriage_date_persian || family.marriage_date_text || family.marriage_place) {
        out.push('1 MARR');
        if (marriageDate) out.push(`2 DATE ${marriageDate}`);
        if (family.marriage_place) out.push(`2 PLAC ${esc(family.marriage_place)}`);
        const persian = family.marriage_date_persian || family.marriage_date_text;
        if (persian) pushNote(2, `تاریخ ازدواج شمسی: ${persian}`);
      }
      for (const link of familyChildren.filter(x => x.family_id === family.id && personIds.has(x.child_id))) {
        out.push(`1 CHIL @${personIds.get(link.child_id)}@`);
      }
      if (family.note) pushNote(1, family.note);
    }

    out.push('0 TRLR');
    return out.join('\n') + '\n';
  }

  function validateGedcom(text) {
    const lines = String(text).trim().split(/\r?\n/);
    const errors = [];
    if (lines[0] !== '0 HEAD') errors.push('missing HEAD');
    if (lines[lines.length - 1] !== '0 TRLR') errors.push('missing TRLR');
    if (!lines.includes('2 VERS 5.5.1')) errors.push('missing GEDCOM 5.5.1');
    if (!lines.includes('1 CHAR UTF-8')) errors.push('missing UTF-8');
    const defined = new Set();
    const referenced = new Set();
    for (const line of lines) {
      const definition = line.match(/^0 @([^@]+)@ (INDI|FAM)$/);
      if (definition) defined.add(definition[1]);
      for (const match of line.matchAll(/@([IF]\d+)@/g)) {
        if (!definition || match[1] !== definition[1]) referenced.add(match[1]);
      }
      if (!/^\d+ /.test(line)) errors.push(`bad line: ${line}`);
    }
    for (const ref of referenced) if (!defined.has(ref)) errors.push(`missing xref ${ref}`);
    return { ok: errors.length === 0, errors, defined: defined.size, referenced: referenced.size };
  }

  return { buildGedcom, validateGedcom, gedcomDate };
});
