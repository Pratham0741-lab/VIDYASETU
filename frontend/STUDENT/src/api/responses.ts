/**
 * Response view types.
 *
 * GENERATED where the OpenAPI file now has a response schema (GET /auth/me,
 * /schemes, /applications/{id}/history, /applications/{id}/selection-result):
 * those types are aliases of `components["schemas"]` in ./schema.ts.
 *
 * NOT IN OPENAPI (hand-kept, narrow): every other type below. They list only
 * the fields this app reads, checked against live responses
 * (docs/live-shapes). Replace each with a generated type when the backend
 * documents it (docs/BACKEND_REQUESTS.md R1).
 */
import type { components } from './schema';

type Schemas = components['schemas'];

export type AppRole =
  | 'APPLICANT'
  | 'SUPER_ADMIN'
  | 'MINISTRY_OFFICER'
  | 'STATE_NODAL_OFFICER'
  | 'DISTRICT_NODAL_OFFICER'
  | 'INSTITUTE_NODAL_OFFICER'
  | 'COMMITTEE'
  | 'AUDITOR';

/** POST /auth/login */
export interface TokenPair {
  access_token: string;
  token_type: 'Bearer';
  expires_in: number;
  refresh_token: string;
  refresh_expires_in: number;
}

/** POST /auth/register */
export interface RegisterResult {
  account_id: string;
  applicant_id: string;
}

/** GET /auth/me (generated) */
export type Me = Schemas['MeDto'];

/** GET /schemes (generated; public) */
export type ActiveSchemes = Schemas['ActiveSchemesDto'];
export type ActiveScheme = Schemas['ActiveSchemeVersionDto'];

/**
 * GET /applications/{id}/history (generated). The OpenAPI declares
 * `from_stage` as `type: object`, but the value is a stage string or null
 * (BACKEND_REQUESTS R8); only that field is narrowed here.
 */
export type HistoryEntry = Omit<Schemas['HistoryEntryDto'], 'from_stage'> & { from_stage: string | null };
export type ApplicationHistory = Omit<Schemas['ApplicationHistoryDto'], 'history'> & { history: HistoryEntry[] };

/** GET /applicants/me (identifiers masked by the backend) */
export interface ApplicantProfile {
  applicant_id: string;
  first_name: string;
  last_name: string;
  category: string | null;
  gender: string | null;
  dob: string | null;
  is_disabled: boolean | null;
  domicile_state: string | null;
  domicile_district: string | null;
  annual_income: string | null;
  email?: string | null;
  phone?: string | null;
  /** Masked by the backend, e.g. XXXXXX1234. */
  bank_account_masked?: string | null;
  caste_cert_number_masked?: string | null;
  editable_fields?: string[];
  preferred_language: string;
  supported_languages: string[];
}

/** GET/POST /applicants/me/consents */
export interface ConsentPurpose {
  purpose: string;
  required_for_applications: boolean;
  title_key: string;
  text_key: string;
  title: string;
  text: string;
  current: boolean;
  status: 'GIVEN' | 'WITHDRAWN' | 'NOT_GIVEN';
  status_notice_version: string | null;
}
export interface ConsentState {
  notice_version: string;
  language: string;
  purposes: ConsentPurpose[];
  missing_for_applications: string[];
  history: Array<{ purpose: string; status: string; notice_version: string; language: string; at: string }>;
}

/** Scheme entry of POST /schemes/check-eligibility */
export interface RuleResult {
  rule_id: string;
  rule_type: string;
  verdict: string;
  value: unknown;
  message_key: string | null;
  explanation: string | null;
}
export interface SchemeResult {
  scheme_code: string;
  scheme_name: string;
  version_no: number;
  scheme_version_id: string;
  outcome: string;
  eligible: boolean;
  failed_rules: Array<{ rule_id: string; message_key: string | null; explanation: string }>;
  error_rules: Array<{ rule_id: string; explanation: string }>;
  rules: RuleResult[];
}
export interface EligibilityCheck {
  evaluated_at: string;
  schemes_evaluated: number;
  eligible: SchemeResult[];
  not_eligible: SchemeResult[];
  indeterminate: SchemeResult[];
}

/** GET /schemes/{code}/versions/{version}/form-schema */
export interface FormField {
  key: string;
  path: string;
  types: string[];
  used_by: Array<{ rule_id: string; rule_type: string }>;
  options: unknown[];
  limits: Array<{ rule_id: string; param: string; value: unknown }>;
}
export interface FormSchema {
  scheme_code: string;
  scheme_name: string;
  version_no: number;
  scheme_version_id: string;
  status: string;
  fields: FormField[];
  documents: { required_documents: string[]; rule_doc_refs: Array<{ doc_ref: string; rule_ids: string[] }>; checklist: string[] };
  unparseable_rules: unknown[];
}

/** GET /applications/{id} (and list items) */
export type Stage =
  | 'SUBMITTED'
  | 'INO_VERIFIED'
  | 'DNO_VERIFIED'
  | 'SNO_VERIFIED'
  | 'MINISTRY_APPROVED'
  | 'DEFECTIVE'
  | 'REJECTED'
  | 'DISBURSED'
  | 'WITHDRAWN';
export interface Application {
  id: string;
  application_no: string;
  scheme_version_id: string;
  academic_year: string;
  current_stage: Stage;
  status: string;
  institution_name: string | null;
  course_name: string | null;
  submitted_at: string | null;
  stage_entered_at: string | null;
  stage_due_at: string | null;
  needs_eligibility_review: boolean;
}
export interface EligibilityGate {
  outcome: string;
  routed_to: Stage;
  needs_eligibility_review: boolean;
  failed_rules: Array<{ rule_id: string; message_key: string | null; explanation: string }>;
  error_rules: Array<{ rule_id: string; explanation: string }>;
}
export type CreatedApplication = Application & { eligibility_gate: EligibilityGate | null };

/** Application drafts */
export interface Draft {
  id: string;
  status: string;
  scheme_version_id: string | null;
  academic_year: string | null;
  institution_name: string | null;
  institution_code: string | null;
  course_name: string | null;
  course_year: number | null;
  is_hosteller: boolean | null;
  declared: Record<string, unknown> | null;
  submitted_application_id: string | null;
  updated_at: string;
}
export interface DraftSubmitResult {
  draft: Draft;
  application: CreatedApplication;
}

/** Documents */
export type DocumentState = 'MISSING' | 'QUALITY_REJECTED' | 'PROCESSING' | 'FAILED' | 'COMPLETED' | string;
export interface DocumentQuality {
  usable: boolean | null;
  issues: string[];
  /** Findings that never block the scan (blur, crop, low resolution). */
  warnings?: string[];
  confidence: number | null;
}
export interface UploadResult {
  status: 'PROCESSING' | 'QUALITY_REJECTED';
  document_id: string;
  document_type: string;
  uploaded_at: string;
  ml_mode: string;
  mock_notice?: string;
  quality: DocumentQuality;
}
/** Item of GET /applications/{id}/documents -> documents[] (live: no ml_mode here). */
export interface DocumentView {
  document_id: string;
  document_type: string;
  file_name: string;
  file_size_bytes: number;
  uploaded_at: string;
  state: DocumentState;
  quality: DocumentQuality | null;
  verification_status: string | null;
  /** What the scan read, each field with its confidence (null value: not read). */
  extraction?: { fields: Array<{ name: string; value: unknown; confidence: number | null }> } | null;
}
/** GET /documents/{id} (polling): the list item plus the ML mode. */
export type DocumentDetail = DocumentView & { ml_mode: string; mock_notice?: string };
/** One row's result: scanned automatically on upload. */
export type SlotOutcome = 'MISSING' | 'SCANNING' | 'VERIFIED' | 'RECEIVED_FLAGGED' | 'RECEIVED_REVIEW' | 'RECEIVED_MANUAL' | 'VISUAL_CHECK' | 'NEEDS_ATTENTION';
/** One verification rule's result, with the compared values (document type rules). */
export interface RuleCheck {
  rule: string;
  field: string;
  mandatory: boolean;
  status: 'PASS' | 'FAIL' | 'NOT_READ' | 'UNAVAILABLE' | 'SKIPPED';
  extracted: string | number | null;
  expected: string | number | null;
  /** Names and dates: why it passed or failed. */
  reason?: string;
}
export type AttentionReason =
  | { code: 'quality'; issues: string[] }
  | { code: 'unreadable' }
  | { code: 'not_read' }
  | { code: 'missing_fields'; fields: string[] }
  | { code: 'not_on_application'; fields: string[] }
  | { code: 'rule_failed'; rule: string; field: string; extracted: string | number | null; expected: string | number | null; reason?: string }
  | { code: 'wrong_type'; detected: string | null }
  | { code: 'type_uncertain' }
  | { code: 'manual_check' }
  | { code: 'visual_check' }
  | { code: 'low_confidence'; fields: string[] }
  | { code: 'profile_mismatch'; fields: string[] };
export interface DocumentReadiness {
  required_slots: string[];
  pending_slots: string[];
  attention_slots: string[];
  /** Received but not verified: an officer checks them; they never hold the application. */
  officer_review_slots?: string[];
  review_fields?: Record<string, string[]>;
  flags?: Record<string, string[]>;
  consistency: string | null;
  consistency_pending: boolean;
  ready: boolean;
  verified: boolean;
}
/** What a checklist row is for; the portal words it (docAbout.*). */
export interface DocumentAbout {
  type: string;
  holder: 'STUDENT' | 'FAMILY';
}
/** A check across documents; `values` in the order its text names them. */
export interface CrossCheck {
  code: string;
  status: 'PASS' | 'FAIL';
  slots: string[];
  values: number[];
}
export interface DocumentSlot {
  slot: string;
  /** Absent from older api builds. */
  about?: DocumentAbout | null;
  optional: boolean;
  document_id: string | null;
  state: DocumentState;
  outcome: SlotOutcome;
  reasons: AttentionReason[];
  review_fields?: string[];
  /** Rule results: what was matched (verified) or what an officer reviews (flagged). */
  checks?: RuleCheck[];
  /** The row the file was uploaded to, when its content showed it belongs in this one. */
  moved_from?: string | null;
  /** Asked for a better photo; never a condition for going on. Absent from older api builds. */
  retake?: { issues: string[]; cut_sides: string[] } | null;
}
export interface ApplicationDocuments {
  application_id: string;
  current_stage: string;
  ml_mode: string;
  mock_notice?: string;
  checklist: string[];
  slots: DocumentSlot[];
  /** Absent from older api builds. */
  cross_checks?: CrossCheck[];
  readiness: DocumentReadiness;
  documents: DocumentView[];
}
/** POST /applications/{id}/documents/complete */
export interface DocumentsComplete {
  application_id: string;
  advanced: boolean;
  current_stage: string;
  needs_eligibility_review?: boolean;
  readiness: DocumentReadiness;
  eligibility_gate: EligibilityGate | null;
}

/** GET /applications/{id}/deficiencies */
export interface DeficiencyItem {
  id: string;
  document_slot: string | null;
  document_type: string | null;
  field: string | null;
  source: 'CHECK' | 'OFFICER' | string;
  problem_code: string | null;
  fix_code: string | null;
  deadline_at: string | null;
  status: string;
  crop_ref: string | null;
}
export interface Deficiency {
  id: string;
  itemised: boolean;
  code: string;
  title: string | null;
  status: string;
  created_at: string;
  items: DeficiencyItem[];
}
/** Why the automatic rule check (not an officer) returned the application. */
export interface RefusedRule {
  rule_id: string;
  message_key: string | null;
  field: string | null;
  yours: string | number | boolean | null;
  limit: string | number | boolean | string[] | null;
  /** Would the details on record pass today? null: not known. */
  passes_now: boolean | null;
}
export interface GateRefusal {
  returned_at: string;
  rules: RefusedRule[];
}
export interface DeficiencyList {
  application_id: string;
  application_no: string;
  current_stage: Stage;
  /** Absent from older api builds. */
  gate_refusal?: GateRefusal | null;
  deficiencies: Deficiency[];
}
export interface ResubmitResult {
  resubmitted: boolean;
  transition: { from_stage: string; to_stage: string } | null;
  items: Array<{ id: string; status: string; problem_code: string }>;
  all_cleared: boolean;
}

/** POST /applications/{id}/resubmit (without open itemised items) */
export interface TransitionResult {
  application: Application;
  transition: { from_stage: string; to_stage: string; trigger_action: string };
}

/**
 * GET /applications/{id}/selection-result (generated). The OpenAPI declares
 * `list.window_closes_at` as `type: object` (a date-time string or null in
 * reality, R8) and `score` as a free-form object; those are narrowed, and
 * `list` is kept nullable as a defensive guard.
 */
export type SelectionResultList = Omit<Schemas['SelectionResultListDto'], 'window_closes_at'> & { window_closes_at: string | null };
export type SelectionScore = { score_type: string; score_value: number; breakdown: unknown };
export type SelectionResult = Omit<Schemas['SelectionResultDto'], 'list' | 'score'> & {
  list: SelectionResultList | null;
  score?: SelectionScore | null;
};

/** GET /notifications */
export interface Notification {
  id: string;
  event_type: string;
  template_key: string;
  application_id: string | null;
  subject: string | null;
  body: string;
  created_at: string;
  read_at: string | null;
}
export interface NotificationList {
  count: number;
  notifications: Notification[];
}

/** POST /grievances, GET /grievances, GET /grievances/{id} */
export type GrievanceStatus = 'OPEN' | 'IN_PROGRESS' | 'RESOLVED' | 'REJECTED';
export type GrievanceSubject = 'APPLICATION' | 'SELECTION' | 'DISBURSEMENT' | 'SELECTION_OBJECTION';
export interface Grievance {
  id: string;
  application_id: string;
  subject_type: GrievanceSubject;
  description: string;
  status: GrievanceStatus;
  status_entered_at: string;
  sla_due_at: string | null;
  resolution_note: string | null;
  resolved_at: string | null;
  created_at: string;
}

/** GET /applications/{id}/contacts: the offices verifying an application (office helpdesks only). */
export interface OfficeContact {
  level: 'INSTITUTE' | 'DISTRICT' | 'STATE';
  name: string;
  helpdesk_email: string | null;
  helpdesk_phone: string | null;
  helpdesk_hours: string | null;
}
export interface ApplicationContacts {
  application_id: string;
  offices: OfficeContact[];
}

/** GET /applications/{id}/disbursements (amount is a decimal string) */
export interface Disbursement {
  id: string;
  installment_no: number;
  academic_year: string;
  component_type: string;
  amount: string;
  currency: string;
  payment_mode: string;
  scheduled_date: string | null;
  status: 'PENDING' | 'PROCESSING' | 'SUCCESS' | 'FAILED' | string;
  utr_number: string | null;
  disbursed_at: string | null;
  failure_reason: string | null;
}

/** GET /institutions (public) */
export interface Institution {
  code: string;
  name: string;
  state: string;
  district: string;
}

/** GET /track/:application_no (public; progress only, no personal data) */
export type TrackStepKey = 'SUBMITTED' | 'INSTITUTE' | 'DISTRICT' | 'STATE' | 'MINISTRY' | 'SELECTED' | 'SANCTIONED' | 'PAID';
export interface TrackStep {
  key: TrackStepKey;
  state: 'done' | 'current' | 'pending' | 'returned' | 'rejected' | 'withdrawn';
  at: string | null;
}
export interface TrackResult {
  application_no: string;
  academic_year: string;
  scheme_name: string;
  steps: TrackStep[];
}

/** One yearly renewal: PENDING (institute) -> ENDORSED (Ministry) -> APPROVED | DISCONTINUED; PENDING -> RETURNED -> PENDING. */
export interface Renewal {
  id: string;
  parent_application_id: string;
  academic_year: string;
  academic_year_number: number;
  passed_previous_year: boolean;
  percentage_obtained: number | null;
  progress_report: string;
  verification_status: string;
  /** the last return by the institute; kept after the report is sent again */
  returned_at: string | null;
  /** when the corrected report is due; null when the server gave no date */
  return_due_at: string | null;
  return_remarks: string | null;
  resubmitted_at: string | null;
  endorsed_at: string | null;
  endorsement_remarks: string | null;
  continuation_verdict: string | null;
  decision_remarks: string | null;
  verified_at: string | null;
  created_at: string;
}
/** GET /applications/:id/renewals; `next` is the renewal that can be sent next. */
export interface RenewalList {
  application_id: string;
  scheme_code: string;
  renewals: Renewal[];
  next: { academic_year: string; academic_year_number: number | null; can_submit: boolean; blocked_reason: string | null };
}
