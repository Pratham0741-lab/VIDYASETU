import type { AttentionReason, SlotOutcome } from './document-readiness';
import { cutSides, qualityCodes, retakeRequest } from './photo-quality';

const doc = (issues: string[], over: object = {}) => ({
  state: 'NEEDS_REVIEW',
  mime_type: 'image/jpeg',
  quality: { issues, cut_sides: [] as string[] },
  ...over,
});
const result = (outcome: SlotOutcome, ...reasons: AttentionReason[]) => ({ outcome, reasons });
const unread: AttentionReason = { code: 'missing_fields', fields: ['issued_date'] };
const failed: AttentionReason = {
  code: 'rule_failed',
  rule: 'income_ceiling',
  field: 'family_income_annual',
  extracted: 700000,
  expected: 250000,
};

describe('photo findings', () => {
  it('gives the mock and the ml service the same codes, without the measurements', () => {
    expect(
      qualityCodes([
        'image_blurred: text edge sharpness 0.21 is below the 0.45 minimum',
        'blurred',
        'page_cropped: the bottom edge of the document is cut off',
        'pdf_encrypted',
      ]),
    ).toEqual(['blurred', 'cut_off_edge', 'pdf_encrypted']);
  });

  it('reads the cut edges, and nothing from anything else', () => {
    expect(cutSides({ cut_sides: ['left', 'bottom'] })).toEqual(['left', 'bottom']);
    expect(cutSides({ cut_sides: ['middle', 3] })).toEqual([]);
    for (const none of [null, undefined, {}, { cut_sides: 'left' }]) {
      expect(cutSides(none)).toEqual([]);
    }
  });
});

describe('asking for a better photo', () => {
  it('asks when something could not be read and the photo explains it', () => {
    expect(retakeRequest(doc(['blurred']), result('RECEIVED_REVIEW', unread))).toEqual({
      issues: ['blurred'],
      cut_sides: [],
    });
    expect(
      retakeRequest(doc(['underexposed']), result('RECEIVED_FLAGGED', failed, unread)),
    ).toEqual({ issues: ['underexposed'], cut_sides: [] });
  });

  it('names the cut edge only for a cut edge', () => {
    const quality = { issues: ['cut_off_edge'], cut_sides: ['right'] };
    expect(
      retakeRequest(doc([], { quality }), result('RECEIVED_REVIEW', unread))?.cut_sides,
    ).toEqual(['right']);
    expect(
      retakeRequest(
        doc([], { quality: { issues: ['blurred'], cut_sides: ['right'] } }),
        result('RECEIVED_REVIEW', unread),
      )?.cut_sides,
    ).toEqual([]);
  });

  it('does not ask about a document that was read, whatever the photo check says', () => {
    expect(retakeRequest(doc(['cut_off_edge']), result('VERIFIED'))).toBeNull();
    // A clearly read value that breaks a rule: a new photo shows the same value.
    expect(retakeRequest(doc(['cut_off_edge']), result('RECEIVED_FLAGGED', failed))).toBeNull();
  });

  it('does not blame a photo without a problem, unless nothing at all was read from it', () => {
    expect(retakeRequest(doc([]), result('RECEIVED_REVIEW', unread))).toBeNull();
    const nothing = result('RECEIVED_MANUAL', { code: 'not_read' });
    expect(retakeRequest(doc([]), nothing)).toEqual({ issues: [], cut_sides: [] });
    expect(retakeRequest(doc([], { mime_type: 'application/pdf' }), nothing)).toBeNull();
  });

  it('does not ask when the scanner was down, for photographs, DigiLocker records or no file', () => {
    const nothing = result('RECEIVED_MANUAL', { code: 'not_read' });
    expect(retakeRequest(doc(['blurred'], { state: 'FAILED' }), nothing)).toBeNull();
    expect(
      retakeRequest(doc(['low_resolution']), result('VISUAL_CHECK', { code: 'visual_check' })),
    ).toBeNull();
    expect(retakeRequest(doc([], { quality: null }), nothing)).toBeNull();
    expect(retakeRequest(null, result('MISSING'))).toBeNull();
  });
});
