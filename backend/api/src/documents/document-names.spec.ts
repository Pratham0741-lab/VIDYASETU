import { compareDocumentNames, documentName, namesCheck } from './document-names';

/** Every name here is made up. */
const compare = (applicant: string, ...names: string[]) =>
  compareDocumentNames(
    names.map((name, i) => ({ slot: `doc ${i + 1}`, name })),
    applicant,
  );

describe('compareDocumentNames', () => {
  const same: Array<[string, string, ...string[]]> = [
    ['a missing middle name', 'Asha Rajesh Verma', 'Asha Rajesh Verma', 'Asha Verma'],
    ['surname first beside the full name', 'Asha Verma', 'Verma Asha', 'Asha Rajesh Verma'],
    ['Hindi beside English', 'Asha Rajesh Verma', 'आशा राजेश वर्मा', 'ASHA RAJESH VERMA'],
    ['two Hindi forms', 'Asha Rajesh Verma', 'आशा वर्मा', 'वर्मा आशा राजेश'],
    ['a bilingual page', 'Asha Verma', 'Asha Verma आशा वर्मा', 'आशा वर्मा', 'Verma Asha'],
    ['a short form', 'Mohammed Asif Ali', 'Mohd Asif Ali', 'Mohammad Asif Ali', 'Md. Asif Ali'],
    ['parts left out of each', 'Asha Rajesh Verma', 'Asha Rajesh', 'Asha Verma'],
    ['the same new surname', 'Asha Verma', 'Asha Kamble', 'Asha Rajesh Kamble'],
    ['an initial for the middle name', 'Asha Verma', 'Asha S. Verma', 'Asha Suresh Verma'],
  ];
  it.each(same)('%s: all match', (_, applicant, ...names) => {
    expect(compare(applicant, ...names)).toEqual({ verdict: 'MATCH', slots: [] });
  });

  it("names the one document in a parent's name, not the others", () => {
    expect(
      compare('Asha Rajesh Verma', 'Asha Verma', 'आशा राजेश वर्मा', 'Rajesh Verma', 'Verma Asha'),
    ).toEqual({ verdict: 'MISMATCH', slots: ['doc 3'] });
  });

  it('two people: a relative, a sound-alike, a stranger', () => {
    for (const [applicant, other] of [
      ['Asha Rajesh Verma', 'Neha Rajesh Verma'],
      ['Usha Verma', 'Asha Verma'],
      ['Mohammed Asif Ali', 'Mohd Arif Ali'],
      ['Asha Verma', 'सुनीता मुंडा'],
    ])
      expect(compare(applicant, applicant, other)).toEqual({
        verdict: 'MISMATCH',
        slots: ['doc 1', 'doc 2'],
      });
  });

  it('two documents that both fit the application but not each other are unclear', () => {
    expect(
      compare('Asha Verma', 'Asha Verma', 'Asha Rajesh Verma', 'Verma Asha', 'Asha Suresh Verma'),
    ).toEqual({ verdict: 'UNCLEAR', slots: ['doc 2', 'doc 4'] });
  });

  it('an own name given only as an initial, or one word, is unclear', () => {
    expect(compare('Asha Rajesh Verma', 'Asha Verma', 'A. R. Verma')?.verdict).toBe('UNCLEAR');
    expect(compare('Asha Rajesh Verma', 'Verma Asha Rajesh', 'A. R. Verma')?.verdict).toBe(
      'UNCLEAR',
    );
    expect(compare('Asha Rajesh Verma', 'Asha Verma', 'Verma')?.verdict).toBe('UNCLEAR');
  });

  it('a short application name does not make equal documents unclear', () => {
    expect(compare('Asha', 'Asha Verma', 'Verma Asha')?.verdict).toBe('MATCH');
    expect(compare('A. Verma', 'Asha Verma', 'Asha Verma')?.verdict).toBe('MATCH');
  });

  it('a clear mismatch is not hidden by an unclear pair', () => {
    const names = ['Asha Verma', 'A. Verma', 'Sunita Munda'];
    expect(compare('Asha Verma', ...names)?.verdict).toBe('MISMATCH');
    expect(compare('Asha Verma', ...[...names].reverse())?.verdict).toBe('MISMATCH');
  });

  it('fewer than two names: nothing to compare', () => {
    expect(compare('Asha Verma')).toBeNull();
    expect(compare('Asha Verma', 'Asha Verma')).toBeNull();
  });

  it('works when the application has no usable name', () => {
    expect(compare('', 'Asha Verma', 'Asha Rajesh Verma')?.verdict).toBe('MATCH');
    expect(compare('', 'Asha Verma', 'Sunita Munda')?.verdict).toBe('MISMATCH');
  });
});

describe('documentName', () => {
  it('reads the holder field of any document type, skipping what was not read', () => {
    expect(documentName({ applicant_name: null, holder_name: ' Asha Verma ' })).toBe('Asha Verma');
    expect(documentName({ candidate_name: 'Asha Verma', father_name: 'Rajesh Verma' })).toBe(
      'Asha Verma',
    );
    expect(documentName({ applicant_name: ' ', father_name: 'Rajesh Verma' })).toBeNull();
  });
});

describe('namesCheck', () => {
  it('only an unclear result is below the default minimum confidence', () => {
    const of = (verdict: 'MATCH' | 'UNCLEAR' | 'MISMATCH') => namesCheck({ verdict, slots: [] });
    expect(of('MATCH')).toEqual({ value: true, confidence: 0.97 });
    expect(of('MISMATCH')).toEqual({ value: false, confidence: 0.97 });
    expect(of('UNCLEAR').confidence).toBeLessThan(0.8);
  });
});
