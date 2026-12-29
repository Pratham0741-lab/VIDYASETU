/**
 * Is the name on a document the applicant's? Pure, unit-tested in
 * name-compare.spec.ts and scored on ml/tests/understanding/cases.csv.
 *
 * It works from what the words of an Indian name mean, not from how many
 * letters agree. The applicant's OWN name decides: relatives share the
 * father's name and the surname, so "Rajesh Verma" (the father) and "Neha
 * Rajesh Verma" (a sister) are not "Asha Rajesh Verma" however similar they
 * look. Two spellings are one word only when they sound the same (Laxmi /
 * Lakshmi), are a written short form (Mohd), or differ by a known reading slip
 * (Sach1n); a one-letter difference (Arif / Asif) is another name.
 *
 * SAME       the name; only a middle name, title, order, spacing or script differs
 * LIKELY     fits through an initial, a short form, a spelling or a reading slip
 * UNCLEAR    too little, or the own name agrees and something else conflicts
 * DIFFERENT  the applicant's own name is not on the document
 *
 * It passes when SAME, or LIKELY with the own name written out. "S. B. Kamble"
 * fits Suresh and his brother Sunil alike, so an officer looks. Nothing here
 * rejects a document: a name that does not pass is flagged for the officer.
 */
export type NameVerdict = 'SAME' | 'LIKELY' | 'UNCLEAR' | 'DIFFERENT';

/** Why; the portals word it (doc.check.name_match.fail.<reason>). */
export type NameReason =
  | 'exact'
  | 'word_order'
  | 'middle_missing'
  | 'surname_missing'
  | 'initials'
  | 'spelling'
  | 'own_name_initial'
  | 'own_name_spelling'
  | 'one_word'
  | 'middle_differs'
  | 'surname_differs'
  | 'parent_name'
  | 'same_family'
  | 'other_person'
  | 'no_name';

export interface NameComparison {
  verdict: NameVerdict;
  reason: NameReason;
  passes: boolean;
}

const TITLES = new Set(
  (
    'mr mrs ms miss shri shree sri smt kumari kum km ku dr prof master er adv ' +
    'श्री श्रीमती सुश्री कुमारी कु डॉ'
  ).split(' '),
);

/** Written short forms and fixed spellings: every word of a line is one word. */
const SHORT_FORMS = [
  'mohammed mohammad mohamed mohamad mohmmad mohmad muhammad muhammed mohd mohmd mhd md mo मो मोहम्मद मुहम्मद',
  'kumar kr कुमार',
  'kumari kri कुमारी',
  'prasad pd prsd प्रसाद',
  'singh sgh sing सिंह सिंग',
  'abdul abd अब्दुल',
  'sheikh shaikh shaik sk shk शेख',
  'verma varma वर्मा',
  'agrawal agarwal aggarwal अग्रवाल',
  'oraon uraon uranw उरांव उराव उराँव',
  'krishna krushna kishan krishan कृष्ण कृष्णा किशन',
].map((line) => new Set(line.split(' ')));

/** Shared first words: in "Mohammed Asif Ali" the own name is Asif, and his brother is Mohammed Arif Ali. */
const SHARED_FIRST = new Set([...SHORT_FORMS[0], 'syed', 'sayyed', 'sayed', 'सैयद', 'सय्यद']);

const DEVANAGARI = /[\u0900-\u097f]/;

// ---------------------------------------------------------------- words

const RELATIVE =
  /(^|\s)([sdwc]\s*\/\s*o\b|(son|daughter|wife)\s+of\b|(पिता|पुत्र|पुत्री|पत्नी)(?=\s))/u;

/** The words of a name: no titles, no relative named after "s/o", digits read as letters. */
function words(name: string): string[] {
  const clean = name
    .normalize('NFKD')
    .replace(/[\u0300-\u036f\u200b-\u200d]/g, '')
    .toLowerCase()
    .replace(/(?<=[a-z])['’`](?=[a-z])/g, '');
  const split = (t: string) => t.split(/[^\u0900-\u0963a-z0-9]+/u).filter(Boolean);
  // "Asha Verma d/o Rajesh Verma" is Asha Verma; "Asha d/o Rajesh Verma" gives her full name.
  const at = RELATIVE.exec(clean);
  const holder = at ? split(clean.slice(0, at.index)) : [];
  const list =
    holder.length > 1 ? holder : split(clean.replace(new RegExp(RELATIVE.source, 'gu'), ' '));
  while (list.length > 1 && TITLES.has(list[0])) list.shift();
  // Numbers standing alone are not part of a name.
  return list.filter((w) => /[a-z\u0904-\u0939\u0958-\u0961]/.test(w)).map(readDigits);
}

/** A digit inside a word is a misread letter: Sach1n, 0raon. */
function readDigits(word: string): string {
  if (DEVANAGARI.test(word)) return word;
  return word.replace(/0/g, 'o').replace(/1/g, 'l').replace(/5/g, 's').replace(/8/g, 'b');
}

// ---------------------------------------------------------------- sound

/**
 * How an English spelling sounds, folding the usual ways of writing one Indian
 * word (Deepika / Dipika, Waghmare / Vaghmare, Qazi / Kazi). "ou" is written
 * for two sounds (Choudhary, Yousuf), so a word can have two.
 */
function sounds(word: string): string[] {
  const fold = (w: string) =>
    w
      .replace(/x/g, 'ks')
      .replace(/ksh/g, 'ks')
      .replace(/dny|gny|jn|gy/g, 'G')
      .replace(/chh?/g, 'C')
      .replace(/ck|c|q/g, 'k')
      .replace(/ph/g, 'f')
      .replace(/z/g, 'j')
      .replace(/sh/g, 's')
      .replace(/([tdkgjb])h/g, '$1')
      .replace(/[wb]/g, 'v')
      .replace(/aa+/g, 'a')
      .replace(/ee+/g, 'i')
      .replace(/oo+/g, 'u')
      .replace(/ao/g, 'av')
      .replace(/ey$/, 'e')
      .replace(/ai$/, 'ay')
      .replace(/([^aeou])y$/, '$1i')
      .replace(/ai|ei/g, 'e')
      .replace(/au/g, 'o')
      .replace(/ia/g, 'iya')
      .replace(/(.)\1+/g, '$1');
  return word.includes('ou')
    ? [fold(word.replace(/ou/g, 'o')), fold(word.replace(/ou/g, 'u'))]
    : [fold(word)];
}

const CONSONANTS: Record<string, string> = {
  क: 'k', ख: 'k', ग: 'g', घ: 'g', ङ: 'n', च: 'C', छ: 'C', ज: 'j', झ: 'j', ञ: 'n',
  ट: 't', ठ: 't', ड: 'd', ढ: 'd', ण: 'n', त: 't', थ: 't', द: 'd', ध: 'd', न: 'n',
  प: 'p', फ: 'f', ब: 'v', भ: 'v', म: 'm', य: 'y', र: 'r', ल: 'l', ळ: 'l', व: 'v',
  श: 's', ष: 's', स: 's', ह: 'h',
}; // prettier-ignore
const VOWELS: Record<string, string> = {
  अ: 'a', आ: 'a', इ: 'i', ई: 'i', उ: 'u', ऊ: 'u', ऋ: 'ri', ए: 'e', ऐ: 'e', ओ: 'o', औ: 'o', ऑ: 'o',
  'ा': 'a', 'ि': 'i', 'ी': 'i', 'ु': 'u', 'ू': 'u', 'ृ': 'ri', 'े': 'e', 'ै': 'e', 'ो': 'o', 'ौ': 'o', 'ॉ': 'o',
}; // prettier-ignore
const NUKTA = '\u093c';
const VIRAMA = '\u094d';

/**
 * A Devanagari word as a pattern over sounds(): the unwritten "a" after a
 * consonant may or may not be written in English (ठाकरे: Thakre, Thakare).
 */
function devanagariPattern(word: string): string {
  let out = '';
  let last = '';
  const put = (sound: string) => {
    if (sound !== last) out += sound;
    last = sound;
  };
  for (let i = 0; i < word.length; i++) {
    const ch = word[i];
    if (CONSONANTS[ch]) {
      let sound = CONSONANTS[ch];
      if (word[i + 1] === NUKTA) {
        if (ch === 'ड' || ch === 'ढ') sound = '[rd]';
        i++;
      }
      if (ch === 'ज' && word[i + 1] === VIRAMA && word[i + 2] === 'ञ') {
        sound = 'G';
        i += 2;
      }
      put(sound);
      const next = word[i + 1];
      if (next === VIRAMA) i++;
      else if (next === undefined) {
        // A final "a" is written only after joined consonants: चंद्र, Chandra.
        if (word[i - 1] === VIRAMA) out += 'a?';
      } else if (!VOWELS[next]) {
        out += 'a?';
        last = '';
      }
    } else if (VOWELS[ch]) {
      out += VOWELS[ch];
      last = '';
    } else if (ch === '\u0902') {
      out += '[nm]';
      last = 'n';
    } else if (ch === '\u0901') out += '[nm]?';
  }
  return out;
}

// ---------------------------------------------------------------- two words

type Relation = 'same' | 'variant' | 'slip' | 'initial' | 'none';

/** One written syllable: सं. for Santosh. */
function devanagariInitial(word: string): boolean {
  return (word.match(/[\u0904-\u0939\u0958-\u0961]/g) ?? []).length === 1;
}

const isInitial = (word: string) =>
  DEVANAGARI.test(word) ? devanagariInitial(word) : word.length === 1;

function sameSound(a: string, b: string, whole = true): boolean {
  const [da, db] = [DEVANAGARI.test(a), DEVANAGARI.test(b)];
  if (da && db) return devanagariPattern(a) === devanagariPattern(b);
  if (!da && !db) return sounds(a).some((s) => sounds(b).includes(s));
  const [hindi, english] = da ? [a, b] : [b, a];
  const pattern = new RegExp(`^${devanagariPattern(hindi)}${whole ? '$' : ''}`);
  return sounds(english).some((s) => pattern.test(s));
}

function relation(a: string, b: string): Relation {
  if (a === b) return 'same';
  const twoScripts = DEVANAGARI.test(a) !== DEVANAGARI.test(b);
  if (twoScripts && !isInitial(a) && !isInitial(b) && sameSound(a, b)) return 'same';
  if (SHORT_FORMS.some((g) => g.has(a) && g.has(b))) return 'variant';
  if (isInitial(a) !== isInitial(b)) {
    const [short, long] = isInitial(a) ? [a, b] : [b, a];
    const fits =
      DEVANAGARI.test(short) || DEVANAGARI.test(long)
        ? DEVANAGARI.test(short) && sameSound(short, long, false)
        : long.startsWith(short);
    return fits ? 'initial' : 'none';
  }
  if (isInitial(a)) return 'none';
  if (sameSound(a, b)) return 'variant';
  if (DEVANAGARI.test(a) || DEVANAGARI.test(b)) return 'none';
  // Letter shapes the reader mixes up: rn / m, c / e.
  const shape = (w: string) => w.replace(/rn/g, 'm').replace(/c/g, 'e');
  if (shape(a) === shape(b)) return 'variant';
  // i / l as well, but Saima and Salma are two names.
  const loose = (w: string) => shape(w).replace(/l/g, 'i');
  return loose(a) === loose(b) ? 'slip' : 'none';
}

/** One letter changed, added or dropped in a word long enough to say so. */
function oneLetterApart(a: string, b: string): boolean {
  if (DEVANAGARI.test(a + b) || Math.min(a.length, b.length) < 5) return false;
  const [s, l] = a.length <= b.length ? [a, b] : [b, a];
  if (l.length - s.length > 1) return false;
  let i = 0;
  while (i < s.length && s[i] === l[i]) i++;
  return s.length === l.length ? s.slice(i + 1) === l.slice(i + 1) : s.slice(i) === l.slice(i + 1);
}

// ---------------------------------------------------------------- two names

/** "Ram Kumar" beside "Ramkumar": the two words become one. */
function joinSplitWords(list: string[], other: string[]): string[] {
  const out = [...list];
  for (let i = 0; i + 1 < out.length; i++) {
    const joined = out[i] + out[i + 1];
    if (isInitial(out[i]) || isInitial(out[i + 1])) continue;
    if (other.some((w) => w === joined || (w.length > 5 && sameSound(w, joined))))
      out.splice(i, 2, joined);
  }
  return out;
}

const result = (verdict: NameVerdict, reason: NameReason, passes?: boolean): NameComparison => ({
  verdict,
  reason,
  passes: passes ?? (verdict === 'SAME' || verdict === 'LIKELY'),
});

function compareWords(docWords: string[], appWords: string[]): NameComparison {
  if (docWords.length === 0 || appWords.length === 0) return result('UNCLEAR', 'no_name');
  if (docWords.join('') === appWords.join('')) return result('SAME', 'exact');
  const doc = joinSplitWords(docWords, appWords);
  const app = joinSplitWords(appWords, doc);

  // "K. Murugan": the initial is the father's, the own name follows it.
  const first = app.findIndex((w) => !isInitial(w));
  const own = SHARED_FIRST.has(app[first]) && app.length - first > 2 ? first + 1 : first;
  if (own < 0) return result('UNCLEAR', 'own_name_initial');
  const surname = app.length - 1 > own && !isInitial(app[app.length - 1]) ? app.length - 1 : -1;

  // Pair the words, the surest relation first; an initial at the front of the
  // document is the own name's before it is anyone else's.
  const pairOf = new Map<number, { doc: number; rel: Relation }>();
  const usedDoc = new Set<number>();
  const order = [own, ...(surname >= 0 ? [surname] : []), ...app.keys()];
  for (const wanted of [['same'], ['variant'], ['slip'], ['initial']] as Relation[][]) {
    for (const a of order) {
      if (pairOf.has(a)) continue;
      const d = doc.findIndex((w, i) => !usedDoc.has(i) && wanted.includes(relation(app[a], w)));
      if (d < 0) continue;
      pairOf.set(a, { doc: d, rel: relation(app[a], doc[d]) });
      usedDoc.add(d);
    }
  }
  const ownPair = pairOf.get(own);
  const surnamePair = surname >= 0 ? pairOf.get(surname) : undefined;
  const missing = [...app.keys()].filter((a) => !pairOf.has(a) && a !== surname);
  const extra = [...doc.keys()].filter((d) => !usedDoc.has(d));

  if (!ownPair) {
    if (doc.length === 1 && surnamePair) return result('UNCLEAR', 'one_word');
    if (!surnamePair && !(surname < 0 && usedDoc.size > 0))
      return result('DIFFERENT', 'other_person');
    // Every word is the student's father's name and surname.
    const middlePair = [...pairOf.entries()].some(([a, p]) => a !== surname && p.rel !== 'initial');
    return result('DIFFERENT', extra.length === 0 && middlePair ? 'parent_name' : 'same_family');
  }
  if (doc.length === 1 || app.length === 1) {
    return doc.length === app.length && ownPair.rel !== 'initial' && ownPair.rel !== 'slip'
      ? result(ownPair.rel === 'same' ? 'SAME' : 'LIKELY', 'spelling')
      : result('UNCLEAR', 'one_word');
  }
  if (surname >= 0 && !surnamePair) {
    if (ownPair.rel === 'initial') return result('DIFFERENT', 'other_person');
    if (extra.length === 0) return result('LIKELY', 'surname_missing');
    const near = extra.some((d) => oneLetterApart(app[surname], doc[d]));
    if (!near || missing.length > 0 || app.length < 3 || extra.length > 1)
      return result('UNCLEAR', 'surname_differs');
    return ownPair.rel === 'slip'
      ? result('UNCLEAR', 'own_name_spelling')
      : result('LIKELY', 'spelling');
  }

  // The words are read in name order, or with the surname first.
  const place = (a: number) => pairOf.get(a)?.doc ?? -1;
  const surnameFirst = surname >= 0 && place(surname) === 0;
  const before = [...doc.keys()].filter((d) => d < ownPair.doc && !(surnameFirst && d === 0));
  const expectedBefore = before.every(
    (d) =>
      SHARED_FIRST.has(doc[d]) || [...pairOf.entries()].some(([a, p]) => p.doc === d && a < own),
  );
  // "Rajesh Asha Verma": the first word is the document holder's own name.
  if (!expectedBefore) return result('UNCLEAR', 'middle_differs');

  if (ownPair.rel === 'initial') {
    const full = missing.length === 0 && extra.length === 0 && app.length > 2;
    return full
      ? result('LIKELY', 'own_name_initial', false)
      : result('UNCLEAR', 'own_name_initial');
  }
  if (ownPair.rel === 'slip') return result('UNCLEAR', 'own_name_spelling');

  const weak = [...pairOf.values()].map((p) => p.rel).filter((r) => r !== 'same');
  if (missing.length > 0 && extra.length > 0) {
    return missing.length === 1 &&
      extra.length === 1 &&
      oneLetterApart(app[missing[0]], doc[extra[0]])
      ? result('LIKELY', 'spelling')
      : result('UNCLEAR', 'middle_differs');
  }
  if (weak.length > 0) return result('LIKELY', weak.includes('initial') ? 'initials' : 'spelling');
  if (missing.length > 0 || extra.length > 0) return result('SAME', 'middle_missing');
  return result('SAME', surnameFirst ? 'word_order' : 'exact');
}

/** Does the document's name hold a word the application's does not (a middle name, say)? */
export function addsWords(document: string, application: string): boolean {
  const app = words(application);
  const doc = joinSplitWords(words(document), app);
  const known = joinSplitWords(app, doc);
  return doc.some((d) => known.every((a) => relation(a, d) === 'none'));
}

const RANK: Record<NameVerdict, number> = { SAME: 3, LIKELY: 2, UNCLEAR: 1, DIFFERENT: 0 };

/** The name read from a document against the applicant's name on record. */
export function compareNames(document: string, application: string): NameComparison {
  const doc = words(document);
  const app = words(application);
  const hindi = doc.filter((w) => DEVANAGARI.test(w));
  // A bilingual certificate prints the name twice; either printing may be read better.
  if (hindi.length > 0 && hindi.length < doc.length) {
    const english = doc.filter((w) => !DEVANAGARI.test(w));
    const both = [compareWords(english, app), compareWords(hindi, app)];
    return RANK[both[1].verdict] > RANK[both[0].verdict] ? both[1] : both[0];
  }
  return compareWords(doc, app);
}
