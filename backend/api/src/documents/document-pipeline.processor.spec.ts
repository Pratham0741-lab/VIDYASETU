import { Prisma } from '@prisma/client';
import { DOMAIN_EVENTS } from '../events/domain-events';
import { DocumentPipelineProcessor, PipelineJob } from './document-pipeline.processor';
import { slotResult } from './document-readiness';
import { canonicalTypeForSlot } from './document-types';
import { verifyDocument } from './document-verification';

jest.mock('../lib/crypto/pii', () => ({
  encryptPII: (plain: string) => Buffer.from(`enc:${plain.length}`),
}));

const job: PipelineJob = {
  documentId: 'doc-1',
  applicationId: 'app-1',
  applicantId: 'applicant-1',
  applicationNo: 'VS-2026-27-TEST',
  jurisdictionState: 'Jharkhand',
  jurisdictionDistrict: 'Ranchi',
  currentStage: 'INO_VERIFIED',
  schemeVersionId: 'version-1',
  slot: 'Domicile certificate',
  bucket: 'documents',
  storageKey: 'k',
  requestId: 'req-1',
};

/**
 * A recorded ML_MODE=real response for a generic identity document, here in
 * a slot with no canonical type ("Domicile certificate"): the classifier guessed
 * CASTE_CERTIFICATE at 0.12, so the caste extractor ran and returned every
 * field of that type - category null at confidence 0.
 */
interface MlResponse {
  classification: {
    value: string;
    confidence: number;
    alternatives: { type: string; confidence: number }[];
  };
  extraction: {
    value: Record<string, unknown>;
    confidence: Record<string, number>;
    raw_text: string;
  };
}

const realGenericDocument: MlResponse = {
  classification: {
    value: 'CASTE_CERTIFICATE',
    confidence: 0.12,
    alternatives: [
      { type: 'INCOME_CERTIFICATE', confidence: 0.12 },
      { type: 'MARKSHEET', confidence: 0.12 },
      { type: 'FEE_RECEIPT', confidence: 0.12 },
    ],
  },
  extraction: {
    value: {
      applicant_name: 'Anita Lakra District Ranchi',
      caste_cert_number: null,
      category: null,
      issued_date: '2026-01-10',
    },
    confidence: { applicant_name: 0.11, caste_cert_number: 0, category: 0, issued_date: 0.11 },
    raw_text: 'GOVERNMENT OF JHARKHAND\nIDENTITY CARD\nName: Anita Lakra\nDistrict: Ranchi',
  },
};

function build(response: MlResponse) {
  let asSystem = false;
  const created: Array<Record<string, unknown>> = [];
  const client = {
    documentExtraction: {
      findFirst: jest.fn().mockResolvedValue(null),
      findMany: jest.fn().mockResolvedValue([]),
      create: jest.fn(({ data }: { data: Record<string, unknown> }) => {
        created.push(data);
        return Promise.resolve({ id: 'ext-1' });
      }),
    },
    // The gate transition and the evaluation it ran (rule reads applicant.category).
    workflowTransition: {
      findFirst: jest.fn().mockResolvedValue({ metadata: { evaluation_run_id: 'run-1' } }),
    },
    ruleEvaluation: {
      findMany: jest
        .fn()
        .mockResolvedValue([
          { expr: 'applicant.category in params.allowed_categories', trace: {} },
        ]),
    },
    // As row-level security answers: no row unless read as SYSTEM.
    applicant: {
      findUnique: jest.fn(() =>
        Promise.resolve(
          asSystem
            ? {
                category: 'ST',
                pvtg_group: null,
                gender: 'FEMALE',
                is_disabled: false,
                disability_percentage: null,
                domicile_state: 'Jharkhand',
                domicile_district: 'Ranchi',
                income: '180000.00',
              }
            : null,
        ),
      ),
    },
    schemeVersion: { findUnique: jest.fn().mockResolvedValue(null) }, // skip the consistency step
    $queryRaw: jest.fn().mockResolvedValue([{ updated: true }]),
  };
  const events = { record: jest.fn() };
  const processor = new DocumentPipelineProcessor(
    { client } as never,
    { get: jest.fn().mockResolvedValue(Buffer.from('png')) } as never,
    {
      engineLabel: 'ML_SERVICE',
      classifyDocument: jest.fn().mockResolvedValue(response.classification),
      extractFields: jest.fn().mockResolvedValue(response.extraction),
    } as never,
    {
      run: jest.fn(async (_requestId: string, fn: () => Promise<unknown>) => {
        asSystem = true;
        try {
          return await fn();
        } finally {
          asSystem = false;
        }
      }),
    } as never,
    {
      documents: {
        reviewThresholds: { default: 0.85 },
        valueTolerance: 0.05,
        consistencyMinConfidence: 0.8,
      },
    } as never,
    events as never,
    { info: jest.fn(), warn: jest.fn(), error: jest.fn() } as never,
  );
  return { processor, client, events, created };
}

const flagCalls = (client: { $queryRaw: jest.Mock }): unknown[][] =>
  (client.$queryRaw.mock.calls as unknown[][]).filter((call) =>
    (call[0] as TemplateStringsArray).join('?').includes('document_system_flag_application'),
  );

describe('DocumentPipelineProcessor eligibility cross-check', () => {
  it('does not flag a generic document misread as a caste certificate with a null category', async () => {
    const { processor, client, events, created } = build(realGenericDocument);

    await processor.process(job, { attempt: 1, finalAttempt: true });

    expect(created).toHaveLength(1);
    expect(created[0].status).toBe('COMPLETED');
    expect(created[0].review_status).toBe('NEEDS_REVIEW'); // still reviewed, for the right reason
    expect(created[0].eligibility_mismatches).toBe(Prisma.DbNull);
    // needs_eligibility_review is raised only through this function: never called.
    expect(flagCalls(client)).toHaveLength(0);
    expect(events.record).not.toHaveBeenCalledWith(
      DOMAIN_EVENTS.DOCUMENT_ELIGIBILITY_MISMATCH,
      expect.anything(),
    );
  });

  it('still flags a category that was actually read and disagrees', async () => {
    const readSc: MlResponse = {
      ...realGenericDocument,
      extraction: {
        ...realGenericDocument.extraction,
        value: { ...realGenericDocument.extraction.value, category: 'SC' },
        confidence: { ...realGenericDocument.extraction.confidence, category: 0.91 },
      },
    };
    const { processor, client, events, created } = build(readSc);

    await processor.process(job, { attempt: 1, finalAttempt: true });

    expect(created[0].eligibility_mismatches).toEqual([
      { field: 'category', sensitive: false, source: 'recorded' },
    ]);
    const calls = flagCalls(client);
    expect(calls).toHaveLength(1);
    // document_system_flag_application(<application>::uuid, true, ...): raises needs_eligibility_review.
    expect(calls[0][1]).toBe('app-1');
    expect((calls[0][0] as TemplateStringsArray).join('?')).toMatch(/\?::uuid, true,/);
    expect(events.record).toHaveBeenCalledWith(
      DOMAIN_EVENTS.DOCUMENT_ELIGIBILITY_MISMATCH,
      expect.objectContaining({
        fields: [{ field: 'category', sensitive: false, source: 'recorded' }],
      }),
    );
  });

  it.each([
    [185000, false], // within the 5% tolerance of the recorded 180000
    [320000, true],
  ])('compares a family income of %d with the recorded one', async (income, flagged) => {
    const { processor, client, created } = build({
      ...realGenericDocument,
      extraction: {
        value: { family_income_annual: income },
        confidence: { family_income_annual: 0.95 },
        raw_text: '',
      },
    });
    client.ruleEvaluation.findMany.mockResolvedValue([
      { expr: 'applicant.family_income_annual <= params.income_ceiling', trace: {} },
    ]);

    await processor.process(job, { attempt: 1, finalAttempt: true });

    expect(flagCalls(client)).toHaveLength(flagged ? 1 : 0);
    // The field's name only: the amounts are never stored with the mismatch.
    expect(created[0].eligibility_mismatches).toEqual(
      flagged
        ? [{ field: 'family_income_annual', sensitive: true, source: 'recorded' }]
        : Prisma.DbNull,
    );
  });
});

/**
 * ML_MODE=real and the three types the ml service does not know (domicile,
 * UGC-NET scorecard, research progress report): the upload is processed, the
 * document goes to an officer ("needs review"), and the officer is told. Never
 * an error, never "upload again" (that is only for a file unusable as a file).
 */
describe('ML_MODE=real: document types the ml service does not know', () => {
  const slots = [
    'Domicile certificate',
    'UGC-NET (JRF) or Joint CSIR-UGC NET qualifying scorecard',
    'research_progress_report',
  ];

  it.each(slots)('%s: completed, routed to an officer, officer notified', async (slot) => {
    const { processor, events, created } = build(realGenericDocument);

    await processor.process({ ...job, slot }, { attempt: 1, finalAttempt: true });

    expect(created).toHaveLength(1);
    expect(created[0].status).toBe('COMPLETED');
    expect(created[0].review_status).toBe('NEEDS_REVIEW');
    expect(events.record).toHaveBeenCalledWith(
      DOMAIN_EVENTS.DOCUMENT_NEEDS_REVIEW,
      expect.objectContaining({ document_id: 'doc-1', document_slot: slot }),
    );
  });

  it.each(slots)(
    '%s: what the generic reader returns is "officer review", not re-upload',
    (slot) => {
      const type = canonicalTypeForSlot(slot);
      expect(['DOMICILE_CERTIFICATE', 'NET_SCORECARD', 'RESEARCH_PROGRESS_REPORT']).toContain(type);
      const fields = realGenericDocument.extraction.value;
      const verification = verifyDocument(type, fields, {
        applicant_name: 'Anita Lakra',
        category: 'ST',
        entered_income: null,
        entered_percentage: null,
        entered_marks: null,
        institution_name: 'Ranchi University',
        institution_code: 'JH-RAN-01',
        academic_year: '2026-27',
        income_ceiling: null,
        min_percentage: null,
        income_validity_months: 12,
        domicile_state: 'Jharkhand',
        domicile_district: 'Ranchi',
        now: new Date('2026-12-06T00:00:00Z'),
      });
      expect(verification!.result).toBe('UNREAD');
      const doc = {
        state: 'COMPLETED',
        quality: { usable: true, issues: [] },
        extraction: {
          status: 'COMPLETED',
          review_status: 'NEEDS_REVIEW',
          review_threshold: 0.85,
          classification: { type: 'CASTE_CERTIFICATE', confidence: 0.12, matches_slot: false },
          fields: Object.entries(fields).map(([name, value]) => ({
            name,
            value,
            review: 'NEEDS_REVIEW',
          })),
          eligibility_mismatches: null,
        },
      };
      const outcome = slotResult(slot, doc as never, false, verification).outcome;
      expect(['RECEIVED_REVIEW', 'RECEIVED_MANUAL']).toContain(outcome);
    },
  );

  it('the ml service unreachable after retries: stored as FAILED, an officer reads it', async () => {
    const { processor, created } = build(realGenericDocument);
    (
      processor as unknown as { ml: { extractFields: jest.Mock } }
    ).ml.extractFields.mockRejectedValue(new Error('ml down'));

    await processor.process(
      { ...job, slot: 'Domicile certificate' },
      { attempt: 3, finalAttempt: true },
    );

    expect(created[0].status).toBe('FAILED');
    expect(slotResult('Domicile certificate', { state: 'FAILED' } as never).outcome).toBe(
      'RECEIVED_MANUAL',
    );
  });
});

describe('DocumentPipelineProcessor document consistency', () => {
  const POST_MATRIC = {
    config: {
      required_documents: ['Income', 'Marks', 'Caste', 'Disability certificate (if applicable)'],
    },
  };

  /** Every slot already read; the ml service answers with `ml`. */
  async function run(
    names: Array<string | null>,
    ml: { value: object; confidence: object },
    first = 'Income',
  ) {
    let asSystem = false;
    const slots = [first, ...POST_MATRIC.config.required_documents.slice(1)];
    const client = {
      documentExtraction: {
        findFirst: jest.fn().mockResolvedValue({ id: 'e1' }),
        findMany: jest.fn().mockResolvedValue(
          slots.flatMap((document_slot, i) =>
            names[i]
              ? [
                  {
                    document_slot,
                    extracted_data: { applicant_name: names[i], income: { redacted: true } },
                  },
                ]
              : [],
          ),
        ),
      },
      schemeVersion: {
        findUnique: jest.fn().mockResolvedValue({ config: { required_documents: slots } }),
      },
      // As row-level security answers: no row unless read as SYSTEM.
      applicant: {
        findUnique: jest.fn(() =>
          Promise.resolve(asSystem ? { first_name: 'Asha Rajesh', last_name: 'Verma' } : null),
        ),
      },
      $queryRaw: jest.fn().mockResolvedValue([{ updated: true }]),
    };
    const system = async (_requestId: string, fn: () => Promise<unknown>) => {
      asSystem = true;
      try {
        return await fn();
      } finally {
        asSystem = false;
      }
    };
    const events = { record: jest.fn() };
    const processor = new DocumentPipelineProcessor(
      { client } as never,
      {} as never,
      {
        engineLabel: 'ML_SERVICE',
        checkConsistency: jest.fn().mockResolvedValue({ ...ml, details: {} }),
      } as never,
      { run: jest.fn(system) } as never,
      { documents: { consistencyMinConfidence: 0.8 } } as never,
      events as never,
      { info: jest.fn() } as never,
    );
    await processor.process(job, { attempt: 1, finalAttempt: true });
    if (flagCalls(client).length === 0) return null;
    const [, , status, details] = flagCalls(client)[0];
    return {
      status,
      details: JSON.parse(details as string) as Record<string, unknown>,
      event: (events.record.mock.calls as unknown[][])[0][1],
    };
  }

  it('compares the names itself: Hindi and short forms agree, whatever the ml service says', async () => {
    const r = await run(['आशा राजेश वर्मा', 'Asha Verma', 'VERMA ASHA'], {
      value: { names_match: false, dob_match: true },
      confidence: { names_match: 0.97, dob_match: 0.99 },
    });
    expect(r?.status).toBe('CONSISTENT');
    expect(r?.details).toMatchObject({
      checks: { names_match: true, dob_match: true },
      names_to_compare: [],
    });
  });

  it('names the document that belongs to someone else, by slot and never by name', async () => {
    const r = await run(['Rajesh Verma', 'Asha Verma', 'Asha Rajesh Verma'], {
      value: { names_match: true },
      confidence: { names_match: 0.99 },
    });
    expect(r?.status).toBe('INCONSISTENT');
    expect(r?.details).toMatchObject({
      checks: { names_match: false },
      names_to_compare: ['Income'],
    });
    expect(JSON.stringify([r?.details, r?.event])).not.toContain('Verma');
  });

  it('an income certificate in a parent’s name does not contradict the other documents', async () => {
    const names = ['Rajesh Verma', 'Asha Verma', 'Asha Rajesh Verma'];
    const r = await run(names, { value: {}, confidence: {} }, 'Family Income Certificate');
    expect(r?.status).toBe('CONSISTENT');
    expect(r?.details.names_to_compare).toEqual([]);
    // Someone outside the family is still a conflict.
    const other = await run(
      ['Sunita Munda', ...names.slice(1)],
      { value: {}, confidence: {} },
      'Family Income Certificate',
    );
    expect(other?.details.names_to_compare).toEqual(['Family Income Certificate']);
  });

  it('an own name given only as an initial is uncertain', async () => {
    const r = await run(['A. R. Verma', 'Asha Verma', 'Asha Verma'], { value: {}, confidence: {} });
    expect(r?.status).toBe('UNCERTAIN');
    expect(r?.details.names_to_compare).toEqual(['Income']);
  });

  it('runs without an empty "(if applicable)" document, and with one that was uploaded', async () => {
    const own = ['Asha Verma', 'Asha Verma', 'Asha Verma'];
    const ml = { value: {}, confidence: {} };
    expect((await run([...own, null], ml))?.details).toMatchObject({
      checks: { names_match: true },
      documents_compared: 3,
    });
    const uploaded = await run([...own, 'Sunita Munda'], ml);
    expect(uploaded?.status).toBe('INCONSISTENT');
    expect(uploaded?.details).toMatchObject({
      names_to_compare: ['Disability certificate (if applicable)'],
      documents_compared: 4,
    });
  });

  it('still waits for a required document', async () => {
    expect(await run(['Asha Verma', null, 'Asha Verma'], { value: {}, confidence: {} })).toBeNull();
  });
});
