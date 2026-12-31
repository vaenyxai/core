import type {
  AppProfile,
  AskVaenyxConversation,
  AskVaenyxMessage,
  ConversationSearchResponse,
  ConversationForgetPreview,
  DeleteConversationRequest,
  MemoryKind,
  MemoryProvenanceResponse,
  RelayPanel,
  RelayProfileStatus,
  RelayCapabilityStatus,
  RelayUsageResponse,
  RelaySettings,
  RelayTestResult,
  CapabilityTestResult,
  ReasoningEffort,
  ClassifyRoutineResponse,
  ApproveVaenyxMeCandidateRequest,
  AuditEvent,
  BackupListResponse,
  BackupConfigView,
  BackupConfigUpdate,
  ModelProviderInfo,
  PublishPauseState,
  CorrectionsResponse,
  MethodExamplesResponse,
  PreviewSkillRequest,
  SkillImportPreviewResponse,
  ImportSkillRequest,
  ImportSkillResponse,
  ExportSkillResponse,
  AdoptCorrectionRequest,
  AdoptCorrectionResponse,
  RecipeEditDraft,
  UpdateRecipeResponse,
  BootstrapStatus,
  ChangePasswordRequest,
  ChatConnectionTestRequest,
  ChatConnectionTestResult,
  CreateAskVaenyxConversationRequest,
  CreateAskVaenyxMessageRequest,
  CreateAskVaenyxMessageResponse,
  ClientMessageStatus,
  ResolveStructuredQuestionRequest,
  CreateAppProfileRequest,
  CreateAppProfileResponse,
  CreateProjectMemoryRequest,
  CreateProjectRequest,
  CreateTaskRequest,
  CreateVaenyxMeCandidateRequest,
  CatalogueIndex,
  CatalogueInstallPreview,
  InstallRoutineResponse,
  LegalAcknowledgement,
  LegalAcknowledgementsResponse,
  ForgeConnectionTestResult,
  InstanceSettings,
  LibraryMethod,
  LibraryMethodSummary,
  LibraryRoutine,
  LibraryRoutineSummary,
  MethodDraft,
  Mode,
  ModeDigest,
  CreateModeRequest,
  UpdateModeRequest,
  ModeCapabilities,
  DeviceMode,
  SetDeviceModeRequest,
  Project,
  ConversationRoutineDraft,
  DescriptionDraft,
  ProjectInstructionHold,
  RoutineGalleryItem,
  RoutineInputField,
  RoutineJournalEntry,
  RoutinePlan,
  RoutineEditSaveRequest,
  RoutineEditTestRequest,
  ImageAnnotationItem,
  RoutineRunNeedsInput,
  ProjectMemory,
  RejectVaenyxMeCandidateRequest,
  RenameMethodTagResponse,
  PublishMethodResponse,
  PublishRoutineResponse,
  PublishState,
  RunMethodResponse,
  SetTaskScheduleRequest,
  SetupOwnerRequest,
  SystemStatus,
  Task,
  TaskRun,
  TaskRunProgress,
  UpdateAppProfileRequest,
  UpdateAppProfileResponse,
  UpdateProjectMemoryRequest,
  UpdateInstanceSettingsRequest,
  UpdateProjectInstructionsRequest,
  UpdateProjectRequest,
  UpdateVaenyxThreadDetailsRequest,
  UpdateVaenyxThreadProjectRequest,
  UpdateVaenyxThreadStatusRequest,
  UpdateStatus,
  UpdateVaenyxThreadTitleRequest,
  VaenyxMeCandidate,
  VaenyxThread,
  Workspace,
  PhoneAccessStatus,
  PhoneLoginResponse,
  PhoneTunnelResponse,
  InboxSummary,
  PendingCorrectionsResponse,
  RegressionListResponse,
  RegressionResult,
} from "@vaenyx/contracts";
import { formatOwnerSafeError, type OwnerSafeError } from "@vaenyx/contracts";

export type {
  Mode,
  ModeDigest,
  ModeCapabilities,
  DeviceMode,
  UpdateStatus,
  RelayUsageResponse,
  PhoneAccessStatus,
  PhoneLoginResponse,
  PhoneTunnelResponse,
} from "@vaenyx/contracts";

import { showErrorToast, showSavedToast } from "./toast.js";

interface ErrorResponse {
  error?: string;
  ownerError?: OwnerSafeError;
}

function currentLanguage(): "en" | "zh" {
  try {
    return localStorage.getItem("vaenyx.lang") === "zh" ? "zh" : "en";
  } catch {
    return "en";
  }
}

function responseErrorMessage(body: ErrorResponse, fallback: string): string {
  return body.ownerError
    ? formatOwnerSafeError(body.ownerError, currentLanguage())
    : (body.error ?? fallback);
}

// A refusal that carries more than a sentence. Most do not, and every existing
// `catch (error) { error instanceof Error }` keeps working unchanged — this only
// adds the parsed body for the handful of screens that must ACT on the reason
// (today: a publish blocked by an unbuilt capability, which is followed by the
// question in copy pack N3 and needs the names as data, not as prose).
export class VaenyxRequestError extends Error {
  readonly status: number;
  readonly body: Record<string, unknown>;
  constructor(message: string, status: number, body: Record<string, unknown>) {
    super(message);
    this.name = "VaenyxRequestError";
    this.status = status;
    this.body = body;
  }
}

export interface TaskGoal {
  remindAt: string | null;
  id: string;
  version: number;
  title: string;
  steps: { title: string; done: boolean }[];
  taskId: string | null;
  dueDate: string | null;
  archived: boolean;
  updatedAt: string;
}

export type GoalInput = Omit<TaskGoal, "updatedAt" | "id" | "version"> &
  Partial<Pick<TaskGoal, "id" | "version">>;

export const getGoals = () => requestJson<TaskGoal[]>("/v1/task-goals", { cache: "no-store" });
export const putGoal = (input: GoalInput) =>
  requestJson<TaskGoal>("/v1/task-goals", { method: "PUT", body: JSON.stringify(input) });

export type ReminderSettings = {level:"due"|"daily"|"paused"; quietStart:string;quietEnd:string};
export type RoutineSpace = {threadId:string; chatId:string; title:string; layout:"latest"|"journal"|"gallery";results:number;invalid:number;suggestion:"review"|"gallery"|null};
const activitySettings = <T>(path:string, change?:unknown) => requestJson<T>("/v1/"+path,
  change ? {method:"PUT", body:JSON.stringify(change)} : {cache:"no-store"});
export const reminders=(change?: ReminderSettings)=>activitySettings<ReminderSettings>("goal-reminders",change);
export const getSpaces=(change?: Pick<RoutineSpace,"threadId"|"layout"> & {dismiss?:boolean})=>activitySettings<RoutineSpace[]>("routine-spaces",change);

export const actionRequest=<T,>(operation?:"approve"|"cancel",value?:unknown)=>requestJson<T>(
  "/v1/app-actions"+(operation?"/"+operation:""),
  operation?{method:"POST",headers:{"x-vaenyx-action":"1","content-type":"application/json"},body:JSON.stringify(value)}:{cache:"no-store"});

async function requestJson<T>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const response = await fetch(path, {
    credentials: "same-origin",
    headers: {
      accept: "application/json",
      ...(options.body ? { "content-type": "application/json" } : {}),
      ...options.headers,
    },
    ...options,
  });

  if (!response.ok) {
    const body = (await response.json().catch(() => ({}))) as ErrorResponse;
    const message = responseErrorMessage(
      body,
      `Vaenyx request failed with ${response.status}.`,
    );
    // Failed ACTIONS pop a global toast (Oskar, dev.169). Reads and auth
    // checks stay quiet — background polls and the login flow handle their
    // own states.
    const method = (options.method ?? "GET").toUpperCase();
    // A "CODE:sentence" error is one a screen handles with its own richer UI
    // (today: DOCUMENT_NEEDS_OCR opens a window with the fix button in it).
    // The global toast stays quiet for those, or the same words would fire
    // twice — once as a vanishing toast, once as the window.
    const handledElsewhere = /^[A-Z_]+:/.test(message);
    if (method !== "GET" && response.status !== 401 && !handledElsewhere) {
      showErrorToast(message);
    }
    throw new VaenyxRequestError(
      message,
      response.status,
      body as Record<string, unknown>,
    );
  }

  // Settings save themselves the moment they change, which is silent by
  // nature: a successful settings write says so out loud (Oskar, 2026-07-29).
  // Only settings-shaped writes — chat sends and runs have their own visible
  // result and do not need a "saved" popping over them.
  const method = (options.method ?? "GET").toUpperCase();
  if (method !== "GET" && SAVED_TOAST_PATHS.some((rule) => rule.test(path))) {
    showSavedToast(savedToastMessage());
  }

  return (await response.json()) as T;
}

// Which writes count as "a setting the Owner just changed".
const SAVED_TOAST_PATHS = [
  /^\/v1\/settings/,
  /^\/v1\/models\/providers/,
  /^\/v1\/models\/default/,
  /^\/v1\/models\/claude-login\/code/,
  /^\/v1\/voice\/(engine|connect|output|local)/,
  /^\/v1\/vision\/(engine|connect)/,
  /^\/v1\/images\/engine/,
  /^\/v1\/agent-profiles\//,
  /^\/v1\/projects\/[^/]+\/instructions/,
  /^\/v1\/push\/prefs/,
  /^\/v1\/backup\/config/,
  /^\/v1\/modes(\/|$)/,
  /^\/v1\/relay\/settings/,
  /^\/v1\/capabilities/,
  // The third capability layer lives under the key it belongs to rather than
  // under /v1/capabilities, so it needs its own line to say "Saved" like the
  // other two.
  /^\/v1\/app-profiles\/[^/]+\/capabilities/,
];

// The app is bilingual and this bus has no i18n context, so the message comes
// from the same language switch the UI uses.
function savedToastMessage(): string {
  try {
    return localStorage.getItem("vaenyx.lang") === "zh" ? "已保存" : "Saved";
  } catch {
    return "Saved";
  }
}

// WHAT VAENYX KNOWS. Facts are separate from Vaenyx Me traits on purpose: a
// trait is a description ("prefers short answers"), a fact is a value with a
// history ("home_address, 44 New Road, since 2025-03, replacing 12 Old Street").
export interface FactRow {
  confidence: number;
  eventTime: string | null;
  id: string;
  modeId: string | null;
  recordedAt: string;
  slot: string;
  sourceConversationId: string | null;
  sourceDetail: string | null;
  sourceKind: "external" | "manual" | "owner";
  sourceMessageId: string | null;
  supersedesId: string | null;
  validUntil: string | null;
  value: string;
}

export function fetchFacts(): Promise<{ facts: FactRow[] }> {
  return requestJson("/v1/facts");
}

/** Everything one slot has ever been — what "where did I live in March" reads. */
export function fetchFactHistory(slot: string): Promise<{ facts: FactRow[] }> {
  return requestJson(`/v1/facts/history/${encodeURIComponent(slot)}`);
}

export function searchFacts(query: string): Promise<{ facts: FactRow[] }> {
  return requestJson(`/v1/facts/search?q=${encodeURIComponent(query)}`);
}

export function recordFact(body: {
  eventTime?: string | null;
  slot: string;
  sourceDetail?: string | null;
  sourceKind?: "external" | "manual";
  value: string;
}): Promise<{ facts: FactRow[] }> {
  return requestJson("/v1/facts", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

/** Forgetting dates the row rather than deleting it. */
export function forgetFact(id: string): Promise<{ facts: FactRow[] }> {
  return requestJson(`/v1/facts/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
}

export function approveFactCandidate(
  id: string,
): Promise<{ facts: FactRow[] }> {
  return requestJson(`/v1/facts/candidates/${encodeURIComponent(id)}/approve`, {
    method: "POST",
    body: JSON.stringify({}),
  });
}

export function fetchMemoryProvenance(
  kind: MemoryKind,
  id: string,
): Promise<MemoryProvenanceResponse> {
  return requestJson(`/v1/memory/${kind}/${encodeURIComponent(id)}/provenance`);
}

export async function setConversationMemoryExcluded(
  conversationId: string,
  excluded: boolean,
): Promise<void> {
  await requestJson(
    `/v1/memory/sources/conversation/${encodeURIComponent(conversationId)}`,
    { method: "PUT", body: JSON.stringify({ excluded }) },
  );
}

export function previewMemoryFromConversation(
  conversationId: string,
): Promise<ConversationForgetPreview> {
  return requestJson(
    `/v1/memory/sources/conversation/${encodeURIComponent(conversationId)}/forget-preview`,
  );
}

export function forgetMemoryFromConversation(
  conversationId: string,
  previewRevision: string,
): Promise<ConversationForgetPreview> {
  return requestJson(
    `/v1/memory/sources/conversation/${encodeURIComponent(conversationId)}/forget`,
    {
      method: "POST",
      body: JSON.stringify({ previewRevision }),
    },
  );
}

// UPDATING A COMMUNITY ITEM. The dialog asks what it would cost BEFORE
// offering the button, because a version number is not a decision anybody can
// make and the three things that are — your edits, your app keys, your
// examples — are invisible otherwise.
export interface UpdateOffer {
  currentVersion: string;
  examplesKept: number;
  keysNeedingReapproval: string[];
  locallyEdited: boolean;
  newVersion: string;
  recommended: "keep-both" | "update";
  rollbackAvailable: boolean;
}

export function previewUpdate(
  id: string,
  kind: "method" | "routine",
  version: string,
): Promise<{ offer: UpdateOffer | null }> {
  return requestJson(
    `/v1/library/updates/preview?id=${encodeURIComponent(id)}&kind=${kind}&version=${encodeURIComponent(version)}`,
  );
}

// C7 — re-run this household's own examples against the recipe now installed.
// Each case is a real model call, so this is only ever called from a button
// somebody pressed: the product does not spend their money to reassure itself.
export function checkMethodAgainstExamples(
  methodId: string,
): Promise<RegressionResult> {
  return requestJson<RegressionResult>(
    `/v1/library/methods/${encodeURIComponent(methodId)}/check`,
    { method: "POST" },
  );
}

// A9 — how many corrections are waiting, per Method. One request for the whole
// Library: the alternative was opening every Method to find out.
// The permanent conversation for the Mode this session is in, made on first
// ask. The count comes back derived from SQL, so it can never disagree with
// what the list actually shows.
export function fetchInbox(): Promise<InboxSummary> {
  return requestJson<InboxSummary>("/v1/inbox");
}

export function fetchPendingCorrections(): Promise<PendingCorrectionsResponse> {
  return requestJson<PendingCorrectionsResponse>(
    "/v1/library/corrections/pending",
  );
}

export function fetchRegressionChecks(): Promise<RegressionListResponse> {
  return requestJson<RegressionListResponse>("/v1/library/checks");
}

export function previewCatalogueInstall(
  id: string,
  kind: "method" | "routine",
): Promise<CatalogueInstallPreview> {
  return requestJson<CatalogueInstallPreview>(
    `/v1/library/catalogue/install-preview?id=${encodeURIComponent(id)}&kind=${kind}`,
  );
}

export function updateMethodFromCommunity(
  methodId: string,
  version: string,
): Promise<unknown> {
  return requestJson("/v1/library/methods/update", {
    method: "POST",
    body: JSON.stringify({ methodId, version }),
  });
}

export function updateRoutineFromCommunity(
  routineId: string,
  version: string,
): Promise<unknown> {
  return requestJson("/v1/library/routines/update", {
    method: "POST",
    body: JSON.stringify({ routineId, version }),
  });
}

/** Undo. Works with no network — the previous version is on this disk. */
export function rollbackMethod(methodId: string): Promise<unknown> {
  return requestJson("/v1/library/methods/rollback", {
    method: "POST",
    body: JSON.stringify({ methodId }),
  });
}

export function setUpdatePolicy(body: {
  id: string;
  kind: "method" | "routine";
  policy: "follow" | "locked" | "skipped";
  version?: string;
}): Promise<unknown> {
  return requestJson("/v1/library/updates/policy", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

/** What the installer's component page was ticked for, and how each went. */
export function fetchInstalledComponents(): Promise<{
  current: string | null;
  done: { id: string; outcome: string }[];
  wanted: string[];
}> {
  return requestJson("/v1/system/components");
}

export function fetchSystemStatus(): Promise<SystemStatus> {
  return requestJson<SystemStatus>("/v1/system/status");
}

export function shutdownVaenyx(): Promise<{ message: string }> {
  return requestJson<{ message: string }>("/v1/system/shutdown", {
    method: "POST",
    body: JSON.stringify({}),
  });
}

export function restartVaenyx(): Promise<{ message: string }> {
  return requestJson<{ message: string }>("/v1/system/restart", {
    method: "POST",
    body: JSON.stringify({}),
  });
}

// ── Phone access (Settings → Phone access and the first-run step) ────────

export function fetchPhoneAccessStatus(): Promise<PhoneAccessStatus> {
  return requestJson<PhoneAccessStatus>("/v1/phone/status");
}

// `lang` rides along on the three actions because each can come back with a
// `detail` sentence the Owner reads, and a CLI result gives the server no
// other clue which language to say so in.
export function installPhoneTailscale(
  lang: string,
): Promise<PhoneAccessStatus> {
  return requestJson<PhoneAccessStatus>(`/v1/phone/install?lang=${lang}`, {
    method: "POST",
    body: JSON.stringify({}),
  });
}

export function startPhoneLogin(lang: string): Promise<PhoneLoginResponse> {
  return requestJson<PhoneLoginResponse>(`/v1/phone/login?lang=${lang}`, {
    method: "POST",
    body: JSON.stringify({}),
  });
}

export function enablePhoneTunnel(lang: string): Promise<PhoneTunnelResponse> {
  return requestJson<PhoneTunnelResponse>(`/v1/phone/tunnel?lang=${lang}`, {
    method: "POST",
    body: JSON.stringify({}),
  });
}

export function fetchBackups(): Promise<BackupListResponse> {
  return requestJson<BackupListResponse>("/v1/system/backups");
}

// Disconnect the community publishing session (local token cleared; the
// account itself is untouched — signing in again relinks it).
export function disconnectPublishService(): Promise<{ message: string }> {
  return requestJson<{ message: string }>("/v1/publish-auth", {
    method: "DELETE",
  });
}

export function fetchBackupConfig(): Promise<BackupConfigView> {
  return requestJson<BackupConfigView>("/v1/system/backup-config");
}

export function saveBackupConfig(
  config: BackupConfigUpdate,
): Promise<BackupConfigView> {
  return requestJson<BackupConfigView>("/v1/system/backup-config", {
    method: "PUT",
    body: JSON.stringify(config),
  });
}

export function createBackup(): Promise<{ message: string }> {
  return requestJson<{ message: string }>("/v1/system/backups", {
    method: "POST",
    body: JSON.stringify({}),
  });
}

export function restoreBackup(id: string): Promise<{ message: string }> {
  return requestJson<{ message: string }>(
    `/v1/system/backups/${encodeURIComponent(id)}/restore`,
    { method: "POST", body: JSON.stringify({}) },
  );
}

export function fetchBootstrapStatus(): Promise<BootstrapStatus> {
  return requestJson<BootstrapStatus>("/v1/bootstrap/status");
}

export function setupOwner(input: SetupOwnerRequest): Promise<BootstrapStatus> {
  return requestJson<BootstrapStatus>("/v1/setup", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function loginOwner(password: string): Promise<BootstrapStatus> {
  return requestJson<BootstrapStatus>("/v1/auth/login", {
    method: "POST",
    body: JSON.stringify({ password }),
  });
}

export async function logoutOwner(): Promise<void> {
  await requestJson<{ message: string }>("/v1/auth/logout", {
    method: "POST",
    body: JSON.stringify({}),
  });
}

export function changeOwnerPassword(
  input: ChangePasswordRequest,
): Promise<{ message: string }> {
  return requestJson<{ message: string }>("/v1/auth/change-password", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

// Publishing (library-architecture §16): the Owner's Google link + which items are
// published, and the action to publish one Method to the community warehouse.
export function fetchPublishState(): Promise<PublishState> {
  return requestJson<PublishState>("/v1/publish/state");
}

// The G2/G2a acceptance every publish carries: the warranty checkbox actively
// confirmed in the publish dialog (copy pack clause 2.3).
export interface PublishAcceptance {
  copyVersion: string;
  language: string;
  warrantyConfirmed: true;
  /** K9: does the publisher want corrections back? Travels alongside the
   *  acceptance rather than inside it — it is a preference, not a consent. */
  receiveExamples?: boolean;
}

// The acceptance record and the K9 preference go up as separate fields; the
// acceptance object itself is closed, and a preference does not belong in a
// legal record.
function publishBody(acceptance: PublishAcceptance): string {
  const { receiveExamples, ...rest } = acceptance;
  return JSON.stringify({ acceptance: rest, receiveExamples });
}

// `lang` rides along because this one can refuse in a sentence the Owner reads:
// a Method needing something Vaenyx cannot do yet is told so here, and the N3
// window that follows it is in both languages.
export function publishMethodToCommunity(
  id: string,
  acceptance: PublishAcceptance,
  lang: string,
): Promise<PublishMethodResponse> {
  return requestJson<PublishMethodResponse>(
    `/v1/library/methods/${encodeURIComponent(id)}/publish?lang=${lang}`,
    { method: "POST", body: publishBody(acceptance) },
  );
}

export function publishRoutineToCommunity(
  id: string,
  acceptance: PublishAcceptance,
): Promise<PublishRoutineResponse> {
  return requestJson<PublishRoutineResponse>(
    `/v1/library/routines/${encodeURIComponent(id)}/publish`,
    { method: "POST", body: publishBody(acceptance) },
  );
}

// Change the public display name (community byline) on the publish service.
export function setPublishDisplayName(
  displayName: string,
): Promise<{ displayName: string }> {
  return requestJson<{ displayName: string }>("/v1/publish-auth/display-name", {
    method: "PATCH",
    body: JSON.stringify({ displayName }),
  });
}

export async function logoutAllDevices(): Promise<void> {
  await requestJson<{ message: string }>("/v1/auth/logout-all", {
    method: "POST",
    body: JSON.stringify({}),
  });
}

export function fetchWorkspace(): Promise<Workspace> {
  return requestJson<Workspace>("/v1/workspace");
}

export function fetchAskVaenyxConversations(): Promise<
  AskVaenyxConversation[]
> {
  return requestJson<AskVaenyxConversation[]>("/v1/ask-vaenyx/conversations");
}

export function createAskVaenyxConversation(
  input: CreateAskVaenyxConversationRequest = {},
): Promise<AskVaenyxConversation> {
  return requestJson<AskVaenyxConversation>("/v1/ask-vaenyx/conversations", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function setReasoningEffort(
  conversationId: string,
  effort: ReasoningEffort,
): Promise<AskVaenyxConversation> {
  return requestJson<AskVaenyxConversation>(
    `/v1/ask-vaenyx/conversations/${conversationId}/reasoning-effort`,
    { method: "PUT", body: JSON.stringify({ effort }) },
  );
}

export function setChatProvider(
  conversationId: string,
  providerId: string | null,
): Promise<AskVaenyxConversation> {
  return requestJson<AskVaenyxConversation>(
    `/v1/ask-vaenyx/conversations/${conversationId}/model-provider`,
    { method: "PUT", body: JSON.stringify({ providerId }) },
  );
}

export function setChatModel(
  conversationId: string,
  model: string | null,
): Promise<AskVaenyxConversation> {
  return requestJson<AskVaenyxConversation>(
    `/v1/ask-vaenyx/conversations/${conversationId}/model`,
    { method: "PUT", body: JSON.stringify({ model }) },
  );
}

export async function deleteAskVaenyxConversation(
  conversationId: string,
  input: DeleteConversationRequest,
): Promise<void> {
  await requestJson<{ message: string }>(
    `/v1/ask-vaenyx/conversations/${conversationId}`,
    {
      method: "DELETE",
      body: JSON.stringify(input),
    },
  );
}

export function previewAskVaenyxConversationDelete(
  conversationId: string,
): Promise<ConversationForgetPreview> {
  return requestJson(
    `/v1/ask-vaenyx/conversations/${encodeURIComponent(conversationId)}/delete-preview`,
  );
}

export function fetchAskVaenyxMessages(
  conversationId: string,
): Promise<AskVaenyxMessage[]> {
  return requestJson<AskVaenyxMessage[]>(
    `/v1/ask-vaenyx/conversations/${conversationId}/messages`,
  );
}

export function resolveStructuredQuestion(
  conversationId: string,
  questionId: string,
  resolution: ResolveStructuredQuestionRequest,
): Promise<CreateAskVaenyxMessageResponse> {
  return requestJson<CreateAskVaenyxMessageResponse>(
    `/v1/ask-vaenyx/conversations/${conversationId}/questions/${questionId}/resolve`,
    { method: "POST", body: JSON.stringify(resolution) },
  );
}

export function searchConversations(
  query: string,
  limit = 20,
): Promise<ConversationSearchResponse> {
  const params = new URLSearchParams({ q: query, limit: String(limit) });
  return requestJson<ConversationSearchResponse>(
    `/v1/ask-vaenyx/search?${params.toString()}`,
  );
}

// Library v2 (Routine in Chat): the Journal + Gallery for a routine chat, scoped
// to this conversation.
export function fetchFamilyHome(modeId?:string) {
  return requestJson<import("@vaenyx/contracts").FamilyHome>("/v1/family-home" + (modeId ? "?modeId="+encodeURIComponent(modeId):""),{cache:"no-store"});
}
export function changeFamilyHome(change:import("@vaenyx/contracts").HomeChange) {
  return requestJson<import("@vaenyx/contracts").FamilyHome>("/v1/family-home",{method:"POST",body:JSON.stringify(change)});
}

export function fetchChatRoutineData(conversationId: string): Promise<{
  inline?: Record<string,string>;
  journal: RoutineJournalEntry[];
  gallery: RoutineGalleryItem[];
  inputFields: RoutineInputField[];
}> {
  return requestJson<{
    journal: RoutineJournalEntry[];
    gallery: RoutineGalleryItem[];
    inputFields: RoutineInputField[];
  }>(`/v1/ask-vaenyx/conversations/${conversationId}/routine-data`);
}

// Run this routine chat's Routine on a plain message (writes to its Journal +
// Gallery and returns the run result). A multi-field routine returns a
// needs-confirmation payload instead of running; the caller shows the confirm
// card and re-posts with the confirmed structured `input`.
export function runRoutineInChat(
  conversationId: string,
  content: string,
  input?: Record<string, unknown>,
  learn?: boolean,
  imageId?: string,
  language?: string,
  inlineToolId?: string,
  signal?: AbortSignal,
): Promise<RoutineRunResult | RoutineRunNeedsInput> {
  return requestJson<RoutineRunResult | RoutineRunNeedsInput>(
    `/v1/ask-vaenyx/conversations/${conversationId}/routine-run`,
    {
      method: "POST",
      ...(signal ? {signal} : {}),
      body: JSON.stringify({
        content,
        ...(inlineToolId ? {inlineToolId} : {}),
        ...(input ? { input, ...(learn ? { learn: true } : {}) } : {}),
        ...(imageId ? { imageId } : {}),
        ...(language ? { language } : {}),
      }),
    },
  );
}

// Inside a routine chat: is this message content to run on, or a request to
// change the routine itself? "unsure" means the app must ask, never guess.
export function classifyRoutineChatIntent(
  conversationId: string,
  content: string,
  signal?: AbortSignal,
): Promise<{ decision: "feed" | "edit" | "unsure" }> {
  return requestJson<{ decision: "feed" | "edit" | "unsure" }>(
    `/v1/ask-vaenyx/conversations/${conversationId}/routine-chat-intent`,
    {
      method: "POST",
      body: JSON.stringify({ content }),
      ...(signal ? { signal } : {}),
    },
  );
}

// Attach (or change) the Routine on an existing chat — the "+" entry that turns
// an ongoing chat into a routine chat.
export function attachRoutineToChat(
  conversationId: string,
  routineId: string,
): Promise<VaenyxThread> {
  return requestJson<VaenyxThread>(
    `/v1/ask-vaenyx/conversations/${conversationId}/routine`,
    { method: "POST", body: JSON.stringify({ routineId }) },
  );
}

// Multi-model: the Settings "Models" section reads the known providers + their
// status here, and connects/disconnects the API-key + local ones.
export function fetchModelProviders(): Promise<{
  providers: ModelProviderInfo[];
}> {
  return requestJson<{ providers: ModelProviderInfo[] }>(
    "/v1/models/providers",
  );
}

/** What this provider says the Owner's key may use. Asked live — never a
 *  list we keep, because the ids move and a stale menu is a lie. */
// The subscriptions also say which reasoning levels each model takes.
export interface ProviderCatalogue {
  models: string[];
  efforts?: { id: string; efforts: string[]; isDefault: boolean }[];
}

export function fetchProviderModels(id: string): Promise<ProviderCatalogue> {
  return requestJson<ProviderCatalogue>(
    `/v1/models/providers/${encodeURIComponent(id)}/catalogue`,
  );
}

// In-chat background creation (spec §2a): post the "✔ built" confirmation into
// the conversation as a normal assistant message.
export function appendConversationNote(
  conversationId: string,
  content: string,
  role?: "assistant" | "owner",
): Promise<AskVaenyxMessage> {
  return requestJson<AskVaenyxMessage>(
    `/v1/ask-vaenyx/conversations/${conversationId}/notes`,
    {
      method: "POST",
      body: JSON.stringify({ content, ...(role ? { role } : {}) }),
    },
  );
}

// Starts the official `codex login` flow on the machine Vaenyx runs on;
// returns the sign-in URL when the CLI printed one before opening the browser,
// or `detail` (the CLI's first error line) when the flow could not start.
export function startCodexLogin(): Promise<{
  attemptId?: string;
  url: string | null;
  detail: string | null;
  // Whether the CLI's own browser window is visible on the server machine —
  // the page opens its own window only when it is not, so there is one.
  cliWindowVisible?: boolean;
}> {
  return requestJson<{
    attemptId?: string;
    url: string | null;
    detail: string | null;
    cliWindowVisible?: boolean;
  }>("/v1/models/codex/login", { method: "POST" });
}

export function updateCodexComponent(): Promise<{ providers: ModelProviderInfo[] }> {
  return requestJson("/v1/models/codex/component", { method: "POST" });
}

export function updateClaudeComponent(): Promise<{ providers: ModelProviderInfo[] }> {
  return requestJson("/v1/models/claude/component", { method: "POST" });
}

export function fetchCodexLoginStatus(attemptId: string): Promise<{
  status: "pending" | "succeeded" | "failed" | "unknown";
}> {
  return requestJson("/v1/models/codex/login/" + encodeURIComponent(attemptId));
}

export function connectModelProvider(
  id: string,
  input: { apiKey?: string; baseUrl?: string; model?: string },
): Promise<{ providers: ModelProviderInfo[] }> {
  return requestJson<{ providers: ModelProviderInfo[] }>(
    `/v1/models/providers/${encodeURIComponent(id)}`,
    { method: "POST", body: JSON.stringify(input) },
  );
}

// In-app Claude subscription sign-in (codex-login pattern): start returns the
// official sign-in URL to open on any device; after logging in, claude.com
// shows a code — submit it and the official binary completes the exchange.
export function startClaudeLogin(): Promise<{ url: string }> {
  return requestJson<{ url: string }>("/v1/models/claude-login/start", {
    method: "POST",
    body: JSON.stringify({}),
  });
}

export function submitClaudeLoginCode(
  code: string,
): Promise<{ providers: ModelProviderInfo[] }> {
  return requestJson<{ providers: ModelProviderInfo[] }>(
    "/v1/models/claude-login/code",
    { method: "POST", body: JSON.stringify({ code }) },
  );
}

export function disconnectModelProvider(
  id: string,
): Promise<{ providers: ModelProviderInfo[] }> {
  return requestJson<{ providers: ModelProviderInfo[] }>(
    `/v1/models/providers/${encodeURIComponent(id)}`,
    { method: "DELETE" },
  );
}

export function setDefaultModelProvider(
  id: string,
): Promise<{ providers: ModelProviderInfo[] }> {
  return requestJson<{ providers: ModelProviderInfo[] }>(
    `/v1/models/default/${encodeURIComponent(id)}`,
    { method: "POST" },
  );
}

export interface StreamMessageCallbacks {
  onOwner?: (message: AskVaenyxMessage) => void;
  onDelta?: (text: string) => void;
  // Transient progress: a status code for what the turn is doing before text
  // streams, and the model's own thinking where the backend exposes it. Both
  // are display-only and vanish when the reply lands.
  onStatus?: (code: string) => void;
  onThinking?: (text: string) => void;
  // The analysed photo the reply will echo, sent before the words so the
  // picture is there from the start.
  onEchoImage?: (imageId: string) => void;
  signal?: AbortSignal;
}

async function streamMessageRequest(
  path: string,
  content: string,
  callbacks: StreamMessageCallbacks,
  suggestRoutineId?: string,
  suggestTask?: boolean,
  suggestCreate?: "method" | "routine",
  clarifyCreate?: string,
  voiceAudioId?: string,
  imageId?: string,
  imagePrompt?: string,
  annotate?: boolean,
  // A PDF fed with this message, plus the Owner's answer to the M1 cost gate.
  document?: { documentId: string; name: string; acknowledged: boolean },
  clientMessageId?: string,
  // The second to fifth photos of this message (Oskar, 2026-09-16).
  extraImageIds?: string[],
  // H-017: this message asks for the Conversation's way of working to be
  // saved as a Routine; the reply points at the draft (or asks one question).
  saveAsRoutine?: boolean,
  webSearch?: boolean,
  clip?: import("@vaenyx/contracts").CreateAskVaenyxMessageRequest["clip"],
): Promise<CreateAskVaenyxMessageResponse> {
  const response = await fetch(path, {
    method: "POST",
    credentials: "same-origin",
    headers: {
      accept: "text/event-stream",
      "content-type": "application/json",
    },
    body: JSON.stringify({
      content,
      ...(clientMessageId ? { clientMessageId } : {}),
      ...(suggestRoutineId ? { suggestRoutineId } : {}),
      ...(suggestTask ? { suggestTask: true } : {}),
      ...(suggestCreate ? { suggestCreate } : {}),
      ...(clarifyCreate ? { clarifyCreate } : {}),
      ...(voiceAudioId ? { voiceAudioId } : {}),
      ...(imageId ? { imageId } : {}),
      ...(imageId && extraImageIds && extraImageIds.length > 0
        ? { extraImageIds }
        : {}),
      ...(webSearch ? { webSearch: true } : {}),
      ...(clip ? { clip } : {}),
      ...(saveAsRoutine ? { saveAsRoutine: true } : {}),
      ...(imagePrompt ? { imagePrompt } : {}),
      ...(annotate ? { annotate: true } : {}),
      ...(document
        ? {
            documentId: document.documentId,
            documentName: document.name,
            ...(document.acknowledged ? { documentAcknowledged: true } : {}),
          }
        : {}),
    }),
    signal: callbacks.signal,
  });

  if (!response.ok || !response.body) {
    const body = (await response.json().catch(() => ({}))) as ErrorResponse;
    throw new Error(
      body.error ?? `Vaenyx request failed with ${response.status}.`,
    );
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let result: CreateAskVaenyxMessageResponse | null = null;
  let streamError: ErrorResponse | null = null;

  const handleEvent = (block: string): void => {
    let event = "message";
    const dataLines: string[] = [];
    for (const line of block.split("\n")) {
      if (line.startsWith("event:")) {
        event = line.slice(6).trim();
      } else if (line.startsWith("data:")) {
        dataLines.push(line.slice(5).replace(/^ /, ""));
      }
    }
    if (dataLines.length === 0) return;

    const data = JSON.parse(dataLines.join("\n")) as unknown;
    if (event === "owner") {
      callbacks.onOwner?.(data as AskVaenyxMessage);
    } else if (event === "delta") {
      callbacks.onDelta?.((data as { text: string }).text);
    } else if (event === "status") {
      callbacks.onStatus?.((data as { code: string }).code);
    } else if (event === "thinking") {
      callbacks.onThinking?.((data as { text: string }).text);
    } else if (event === "photo") {
      callbacks.onEchoImage?.((data as { imageId: string }).imageId);
    } else if (event === "done") {
      result = data as CreateAskVaenyxMessageResponse;
    } else if (event === "error") {
      streamError = data as ErrorResponse;
    }
  };

  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let separator = buffer.indexOf("\n\n");
    while (separator !== -1) {
      const block = buffer.slice(0, separator);
      buffer = buffer.slice(separator + 2);
      if (block.trim()) handleEvent(block);
      separator = buffer.indexOf("\n\n");
    }
  }
  if (buffer.trim()) handleEvent(buffer);

  if (streamError) {
    const message = responseErrorMessage(
      streamError,
      "Vaenyx Chat could not complete this reply.",
    );
    throw new VaenyxRequestError(
      message,
      502,
      streamError as Record<string, unknown>,
    );
  }
  if (!result) throw new Error("Vaenyx Chat stream ended unexpectedly.");
  return result;
}

export function streamAskVaenyxMessage(
  conversationId: string,
  content: string,
  callbacks: StreamMessageCallbacks,
  suggestRoutineId?: string,
  suggestTask?: boolean,
  suggestCreate?: "method" | "routine",
  clarifyCreate?: string,
  voiceAudioId?: string,
  imageId?: string,
  imagePrompt?: string,
  annotate?: boolean,
  document?: { documentId: string; name: string; acknowledged: boolean },
  clientMessageId?: string,
  extraImageIds?: string[],
  saveAsRoutine?: boolean,
  webSearch?: boolean,
  clip?: import("@vaenyx/contracts").CreateAskVaenyxMessageRequest["clip"],
): Promise<CreateAskVaenyxMessageResponse> {
  return streamMessageRequest(
    `/v1/ask-vaenyx/conversations/${conversationId}/messages/stream`,
    content,
    callbacks,
    suggestRoutineId,
    suggestTask,
    suggestCreate,
    clarifyCreate,
    voiceAudioId,
    imageId,
    imagePrompt,
    annotate,
    document,
    clientMessageId,
    extraImageIds,
    saveAsRoutine,
    webSearch,
    clip,
  );
}

// H-017 · a Routine drafted from what this Conversation actually did.
// Nothing is saved; the Owner reviews it and Saves through createRoutine.
export function draftRoutineFromConversation(
  conversationId: string,
): Promise<ConversationRoutineDraft> {
  return requestJson<ConversationRoutineDraft>(
    `/v1/ask-vaenyx/conversations/${encodeURIComponent(conversationId)}/routine-draft`,
    { method: "POST" },
  );
}

// H-018: draft a Method or Routine from a one-sentence description for
// review. Nothing is saved; Save goes through createMethod / createRoutine.
export function draftFromDescription(
  kind: "method" | "routine",
  description: string,
  signal?: AbortSignal,
): Promise<DescriptionDraft> {
  return requestJson<DescriptionDraft>("/v1/creation-drafts", {
    signal,
    method: "POST",
    body: JSON.stringify({ kind, description }),
  });
}

export function fetchChatClientMessageStatus(
  conversationId: string,
  clientMessageId: string,
): Promise<ClientMessageStatus> {
  return requestJson<ClientMessageStatus>(
    `/v1/ask-vaenyx/conversations/${encodeURIComponent(conversationId)}/messages/client/${encodeURIComponent(clientMessageId)}`,
  );
}

// Library v2 (AI-driven): classify whether the Owner's message calls for a
// Routine or Task before replying. Cached per (conversation, message) so an
// identical message never pays for the model call twice; the caller also
// pre-filters so most plain chatter never reaches here at all.
const classifyCache = new Map<string, ClassifyRoutineResponse>();

export async function classifyMessage(
  conversationId: string,
  content: string,
  // Stop must reach the judge too: without a signal here, pressing Stop did
  // nothing until the model itself started (Oskar, 2026-07-29).
  signal?: AbortSignal,
): Promise<ClassifyRoutineResponse> {
  const key = `${conversationId}\n${content}`;
  const cached = classifyCache.get(key);
  if (cached) return cached;
  const verdict = await requestJson<ClassifyRoutineResponse>(
    `/v1/ask-vaenyx/conversations/${conversationId}/classify`,
    {
      method: "POST",
      body: JSON.stringify({ content }),
      ...(signal ? { signal } : {}),
    },
  );
  classifyCache.set(key, verdict);
  if (classifyCache.size > 200) {
    classifyCache.delete(classifyCache.keys().next().value as string);
  }
  return verdict;
}

export function fetchTaskProgress(id: string): Promise<TaskRunProgress | null> {
  return requestJson<TaskRunProgress | null>(
    `/v1/tasks/${encodeURIComponent(id)}/progress`,
  );
}

// A task follow-up carries whatever a chat message carries — a photo, a PDF,
// something spoken. Underneath it IS a chat message: the server hands both to
// the same function (Oskar, 2026-07-30 — the task screen had only Send).
export function streamTaskMessage(
  taskId: string,
  content: string,
  callbacks: StreamMessageCallbacks,
  extras?: {
    clientMessageId?: string;
    voiceAudioId?: string;
    imageId?: string;
    annotate?: boolean;
    document?: { documentId: string; name: string; acknowledged: boolean };
  },
): Promise<CreateAskVaenyxMessageResponse> {
  return streamMessageRequest(
    `/v1/tasks/${taskId}/messages/stream`,
    content,
    callbacks,
    undefined,
    undefined,
    undefined,
    undefined,
    extras?.voiceAudioId,
    extras?.imageId,
    undefined,
    extras?.annotate,
    extras?.document,
    extras?.clientMessageId,
  );
}

export function fetchTaskClientMessageStatus(
  taskId: string,
  clientMessageId: string,
): Promise<ClientMessageStatus> {
  return requestJson<ClientMessageStatus>(
    `/v1/tasks/${encodeURIComponent(taskId)}/messages/client/${encodeURIComponent(clientMessageId)}`,
  );
}

export function fetchTaskMessages(taskId: string): Promise<AskVaenyxMessage[]> {
  return requestJson<AskVaenyxMessage[]>(`/v1/tasks/${taskId}/messages`);
}

export function fetchTaskRuns(taskId: string): Promise<TaskRun[]> {
  return requestJson<TaskRun[]>(`/v1/tasks/${taskId}/runs`);
}

export function retryTask(taskId: string): Promise<Task> {
  return requestJson<Task>(`/v1/tasks/${taskId}/retry`, {
    method: "POST",
    body: JSON.stringify({}),
  });
}

export function cancelTask(taskId: string): Promise<Task> {
  return requestJson<Task>(`/v1/tasks/${taskId}/cancel`, {
    method: "POST",
    body: JSON.stringify({}),
  });
}

export function sendTaskMessage(
  taskId: string,
  input: CreateAskVaenyxMessageRequest,
): Promise<CreateAskVaenyxMessageResponse> {
  return requestJson<CreateAskVaenyxMessageResponse>(
    `/v1/tasks/${taskId}/messages`,
    {
      method: "POST",
      body: JSON.stringify(input),
    },
  );
}

export function setTaskSchedule(
  taskId: string,
  input: SetTaskScheduleRequest,
): Promise<Task> {
  return requestJson<Task>(`/v1/tasks/${taskId}/schedule`, {
    method: "PUT",
    body: JSON.stringify(input),
  });
}

export function updateVaenyxThreadProject(
  threadId: string,
  input: UpdateVaenyxThreadProjectRequest,
): Promise<VaenyxThread> {
  return requestJson<VaenyxThread>(`/v1/threads/${threadId}/project`, {
    method: "PUT",
    body: JSON.stringify(input),
  });
}

export function updateVaenyxThreadStatus(
  threadId: string,
  input: UpdateVaenyxThreadStatusRequest,
): Promise<VaenyxThread> {
  return requestJson<VaenyxThread>(`/v1/threads/${threadId}/status`, {
    method: "PUT",
    body: JSON.stringify(input),
  });
}

// What the installer's ticks are doing on first boot: which component is
// downloading right now, and how each finished. The first-run model step
// shows this so a ticked 250 MB download is visible work, not a dead wait.
export interface ComponentBootProgress {
  current: string | null;
  done: {
    id: string;
    outcome: "installed" | "failed" | "skipped";
    ownerError?: OwnerSafeError;
  }[];
  wanted: string[];
}

export function fetchComponentProgress(): Promise<ComponentBootProgress> {
  return requestJson<ComponentBootProgress>("/v1/system/components");
}

// Read state lives on the instance, so every device agrees about what has
// been seen (Oskar, 2026-08-16). Fire-and-forget from the caller's point of
// view: a failed mark leaves the dot lit, which is the safe way to be wrong.
export function markVaenyxThreadSeen(threadId: string): Promise<VaenyxThread> {
  return requestJson<VaenyxThread>(`/v1/threads/${threadId}/seen`, {
    method: "POST",
  });
}

export function updateVaenyxThreadTitle(
  threadId: string,
  input: UpdateVaenyxThreadTitleRequest,
): Promise<VaenyxThread> {
  return requestJson<VaenyxThread>(`/v1/threads/${threadId}/title`, {
    method: "PUT",
    body: JSON.stringify(input),
  });
}

export function updateVaenyxThreadDetails(
  threadId: string,
  input: UpdateVaenyxThreadDetailsRequest,
): Promise<VaenyxThread> {
  return requestJson<VaenyxThread>(`/v1/threads/${threadId}/details`, {
    method: "PUT",
    body: JSON.stringify(input),
  });
}

export function createTask(input: CreateTaskRequest): Promise<Task> {
  return requestJson<Task>("/v1/tasks", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function fetchVaenyxMeCandidates(): Promise<VaenyxMeCandidate[]> {
  return requestJson<VaenyxMeCandidate[]>("/v1/vaenyx-me/candidates");
}

// Auto-learn: scan recent activity for stable Owner traits → pending candidates.
export function scanVaenyxMe(): Promise<VaenyxMeCandidate[]> {
  return requestJson<VaenyxMeCandidate[]>("/v1/vaenyx-me/scan", {
    method: "POST",
  });
}

export function createVaenyxMeCandidate(
  input: CreateVaenyxMeCandidateRequest,
): Promise<VaenyxMeCandidate> {
  return requestJson<VaenyxMeCandidate>("/v1/vaenyx-me/candidates", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function approveVaenyxMeCandidate(
  candidateId: string,
  input: ApproveVaenyxMeCandidateRequest,
): Promise<VaenyxMeCandidate> {
  return requestJson<VaenyxMeCandidate>(
    `/v1/vaenyx-me/candidates/${candidateId}/approve`,
    {
      method: "POST",
      body: JSON.stringify(input),
    },
  );
}

export function rejectVaenyxMeCandidate(
  candidateId: string,
  input: RejectVaenyxMeCandidateRequest = {},
): Promise<VaenyxMeCandidate> {
  return requestJson<VaenyxMeCandidate>(
    `/v1/vaenyx-me/candidates/${candidateId}/reject`,
    {
      method: "POST",
      body: JSON.stringify(input),
    },
  );
}

export async function deleteVaenyxMeCandidate(
  candidateId: string,
): Promise<void> {
  await requestJson<{ message: string }>(
    `/v1/vaenyx-me/candidates/${candidateId}`,
    {
      method: "DELETE",
    },
  );
}

export function fetchAppProfiles(signal?: AbortSignal): Promise<AppProfile[]> {
  return requestJson<AppProfile[]>("/v1/app-profiles", { signal, cache: "no-store" });
}

export function renameRelayApp(id: string, displayName: string | null) {
  return requestJson<{ displayName: string | null }>(
    "/v1/app-profiles/" + encodeURIComponent(id) + "/display-name",
    {
      method: "PUT",
      headers: { "x-vaenyx-action": "1", "content-type": "application/json" },
      body: JSON.stringify({ displayName }),
    },
  );
}

export function createAppProfile(
  input: CreateAppProfileRequest,
): Promise<CreateAppProfileResponse> {
  return requestJson<CreateAppProfileResponse>("/v1/app-profiles", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function updateAppProfile(
  profileId: string,
  input: UpdateAppProfileRequest,
): Promise<UpdateAppProfileResponse> {
  return requestJson<UpdateAppProfileResponse>(
    `/v1/app-profiles/${profileId}`,
    {
      method: "PUT",
      body: JSON.stringify(input),
    },
  );
}

// WHAT ONE KEY MAY DO — the third capability layer. A CHANGE SET, never the
// whole list, for the same reason the other two take one: the screen sends the
// tick that was just made, so a screen that went stale cannot silently undo a
// grant it never showed. `approve` carries the capabilities the Owner said yes
// to separately (today: the web), and `lang` rides along because this route
// refuses in words the Owner reads.
export function updateAppProfileCapabilities(
  profileId: string,
  changes: Record<string, boolean>,
  approve: string[],
  lang: string,
): Promise<UpdateAppProfileResponse> {
  return requestJson<UpdateAppProfileResponse>(
    `/v1/app-profiles/${encodeURIComponent(profileId)}/capabilities?lang=${lang}`,
    { method: "PUT", body: JSON.stringify({ changes, approve }) },
  );
}

export function regenerateAppProfileToken(
  profileId: string,
): Promise<CreateAppProfileResponse> {
  return requestJson<CreateAppProfileResponse>(
    `/v1/app-profiles/${profileId}/regenerate-token`,
    { method: "POST", body: JSON.stringify({}) },
  );
}

export function fetchAppProfileToken(
  profileId: string,
): Promise<{ token: string }> {
  return requestJson<{ token: string }>(`/v1/app-profiles/${profileId}/token`);
}

// Engine login status for the Subscription Door: the Owner's own side (what
// can be granted at all) and where every relay key stands.
export interface RelayLogins {
  owner: { "openai-cli": boolean; "claude-cli": boolean };
  apps: {
    id: string;
    "openai-cli": boolean;
    "claude-cli": boolean;
    capabilityStatus: RelayCapabilityStatus[];
  }[];
}

export function fetchRelayLogins(): Promise<RelayLogins> {
  return requestJson<RelayLogins>("/v1/relay/logins");
}

export function grantAppLogin(
  profileId: string,
  engine: "openai-cli" | "claude-cli",
): Promise<{ "openai-cli": boolean; "claude-cli": boolean }> {
  return requestJson<{ "openai-cli": boolean; "claude-cli": boolean }>(
    `/v1/app-profiles/${encodeURIComponent(profileId)}/grant-login`,
    { method: "POST", body: JSON.stringify({ engine }) },
  );
}

export function probeRelayApp(profileId: string): Promise<RelayProfileStatus> {
  return requestJson<RelayProfileStatus>(
    `/v1/app-profiles/${encodeURIComponent(profileId)}/relay-probe`,
    { method: "POST", body: JSON.stringify({}) },
  );
}

export function fetchPushPublicKey(): Promise<{ key: string | null }> {
  return requestJson<{ key: string | null }>("/v1/push/public-key");
}

export function subscribePush(subscription: {
  endpoint: string;
  keys: { p256dh: string; auth: string };
  // Ties the subscription to this device so pushes can be scoped to the mode
  // the device is currently in.
  deviceId?: string;
}): Promise<{ ok: boolean }> {
  return requestJson<{ ok: boolean }>("/v1/push/subscriptions", {
    method: "POST",
    body: JSON.stringify(subscription),
  });
}

export function unsubscribePush(endpoint: string): Promise<{ ok: boolean }> {
  return requestJson<{ ok: boolean }>("/v1/push/subscriptions", {
    method: "DELETE",
    body: JSON.stringify({ endpoint }),
  });
}

export interface VoiceStatus {
  connected: boolean;
  provider: string | null;
  model: string | null;
}

export function fetchVoiceStatus(): Promise<VoiceStatus> {
  return requestJson<VoiceStatus>("/v1/voice/status",{signal:AbortSignal.timeout(15000)});
}

export function setVoiceInput(
  provider: "none" | "groq" | "openai",
): Promise<VoiceStatus> {
  return requestJson<VoiceStatus>("/v1/voice/connect", {
    method: "POST",
    body: JSON.stringify({ provider }),
  });
}

export interface VoiceOutputStatus {
  engine: "none" | "browser" | "gemini" | "local" | "workersai";
  connected: boolean;
  voice: string | null;
  zhVoice?: string;
  enVoice?: string;
}

export interface LocalTtsStatus {
  installed: boolean;
  status: "idle" | "downloading" | "ready" | "error";
  progress: number;
  detail: string | null;
  voices: {
    id: string;
    lang: "zh" | "en";
    label: string;
    downloaded: boolean;
  }[];
}

export function fetchVoiceOutput(): Promise<VoiceOutputStatus> {
  return requestJson<VoiceOutputStatus>("/v1/voice/output");
}

export function connectVoiceOutput(input: {
  engine: "none" | "browser" | "gemini" | "local";
  voice?: string;
  offlineOnly?: true;
}): Promise<VoiceOutputStatus> {
  return requestJson<VoiceOutputStatus>("/v1/voice/output", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export interface SpokenClip {
  audioId: string;
  /** Who really spoke; fellBackFrom is present when the backup stood in. */
  note?: {
    provider: string;
    fellBackFrom?: { provider: string; reason: string };
  } | null;
}

export type VoiceProbe = EngineChoiceValue & { draft?: boolean; side: "primary" | "backup" };
function voiceProbeHeader(probe: VoiceProbe) {
  return { "x-vaenyx-voice-test": encodeURIComponent(JSON.stringify(probe)) };
}

export function synthesizeSpeech(
  text: string,
  options?: { previewLocal: true } | { browserFailed:true } | { probe: VoiceProbe },
): Promise<SpokenClip> {
  return requestJson<SpokenClip>("/v1/voice/speak", {
    method: "POST",
    ...(options && "probe" in options ? { headers: { "content-type": "application/json", ...voiceProbeHeader(options.probe) } } : {}),
    body: JSON.stringify({ text, ...(options && !("probe" in options) ? options : {}) }),
  });
}

export function fetchLocalTts(): Promise<LocalTtsStatus> {
  return requestJson<LocalTtsStatus>("/v1/voice/local");
}

export function installLocalTts(): Promise<LocalTtsStatus> {
  return requestJson<LocalTtsStatus>("/v1/voice/local/install", {
    method: "POST",
    body: JSON.stringify({}),
  });
}

export function removeLocalTtsDownload(): Promise<LocalTtsStatus> {
  return requestJson<LocalTtsStatus>("/v1/voice/local", {
    method: "DELETE",
  });
}

export function setLocalVoice(id: string): Promise<LocalTtsStatus> {
  return requestJson<LocalTtsStatus>("/v1/voice/local/voice", {
    method: "POST",
    body: JSON.stringify({ id }),
  });
}

export function postPresenceHeartbeat(): Promise<{ ok: boolean }> {
  return requestJson<{ ok: boolean }>("/v1/presence", {
    method: "POST",
    body: JSON.stringify({}),
  });
}

export function stopTurn(key: string): Promise<{ ok: boolean }> {
  return requestJson<{ ok: boolean }>("/v1/turns/stop", {
    method: "POST",
    body: JSON.stringify({ key }),
  });
}

export interface PushDiagnostics {
  subscriptions: number;
  lastResult: string | null;
  /** Newest first; the last dozen. */
  recentResults: string[];
}

export function fetchPushStatus(): Promise<PushDiagnostics> {
  return requestJson<PushDiagnostics>("/v1/push/status");
}

export function sendTestPush(): Promise<PushDiagnostics> {
  return requestJson<PushDiagnostics>("/v1/push/test", {
    method: "POST",
    body: JSON.stringify({}),
  });
}

export function localMediaStatus(install = false) {
  return requestJson<{status: string; windowsOcr: boolean}>("/v1/vision/local", {method: install ? "POST" : "GET"});
}

export function localDrawingStatus(install = false) {
  return requestJson<{status: string}>("/v1/images/local", {method: install ? "POST" : "GET"});
}

export interface VisionStatus {
  connected: boolean;
  provider: string | null;
}

export function fetchVisionStatus(): Promise<VisionStatus> {
  return requestJson<VisionStatus>("/v1/vision/status");
}

export function fetchModes(): Promise<Mode[]> {
  return requestJson<Mode[]>("/v1/modes");
}

export function createMode(input: CreateModeRequest): Promise<Mode> {
  return requestJson<Mode>("/v1/modes", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function updateMode(
  modeId: string,
  input: UpdateModeRequest,
): Promise<Mode> {
  return requestJson<Mode>(`/v1/modes/${modeId}`, {
    method: "PUT",
    body: JSON.stringify(input),
  });
}

export function deleteMode(modeId: string): Promise<Mode> {
  return requestJson<Mode>(`/v1/modes/${modeId}`, { method: "DELETE" });
}

export interface PushPrefs {
  chat: boolean;
  scheduled: boolean;
  mode: boolean;
}

export function fetchUpdateStatus(): Promise<UpdateStatus> {
  return requestJson<UpdateStatus>("/v1/system/update");
}

export function changeUpdateChannel(channel:UpdateStatus["channel"],previous:UpdateStatus["channel"]) {
  return requestJson<UpdateStatus>("/v1/system/update/channel", {
    method:"POST", body:JSON.stringify({channel,previous}),
  });
}

export function checkForUpdate(background=false): Promise<UpdateStatus> {
  return requestJson<UpdateStatus>("/v1/system/update/check", {
    method: "POST",
    body: JSON.stringify({background}),
  });
}

export function downloadUpdate(channel: UpdateStatus["channel"], expectedVersion:string): Promise<UpdateStatus> {
  return requestJson<UpdateStatus>("/v1/system/update/download", {
    method: "POST",
    body: JSON.stringify({channel,expectedVersion}),
  });
}

export function fetchPushPrefs(): Promise<PushPrefs> {
  return requestJson<PushPrefs>("/v1/push/prefs");
}

export function updatePushPrefs(input: PushPrefs): Promise<PushPrefs> {
  return requestJson<PushPrefs>("/v1/push/prefs", {
    method: "PUT",
    body: JSON.stringify(input),
  });
}

export function fetchDeviceModes(): Promise<DeviceMode[]> {
  return requestJson<DeviceMode[]>("/v1/mode/devices");
}

export function setDeviceMode(
  deviceId: string,
  input: SetDeviceModeRequest,
): Promise<DeviceMode[]> {
  return requestJson<DeviceMode[]>(`/v1/mode/devices/${deviceId}`, {
    method: "PUT",
    body: JSON.stringify(input),
  });
}

export function forgetDeviceMode(deviceId: string): Promise<DeviceMode[]> {
  return requestJson<DeviceMode[]>(`/v1/mode/devices/${deviceId}`, {
    method: "DELETE",
  });
}

export function applyDeviceMode(
  deviceId: string,
): Promise<{ modeId: string | null }> {
  return requestJson<{ modeId: string | null }>(
    `/v1/mode/devices/${deviceId}/apply`,
    { method: "POST", body: JSON.stringify({}) },
  );
}

export function fetchModeThreads(modeId: string): Promise<VaenyxThread[]> {
  return requestJson<VaenyxThread[]>(`/v1/modes/${modeId}/threads`);
}

// H-007 · answer the one-time capability notice on a mode's card.
export function answerModeCapabilityNotice(
  modeId: string,
  reenable: boolean,
): Promise<{ capabilities: string[] }> {
  return requestJson<{ capabilities: string[] }>(
    `/v1/modes/${encodeURIComponent(modeId)}/capability-notice/${reenable ? "reenable" : "dismiss"}`,
    { method: "POST" },
  );
}

/** A mode's past periodic reports, newest first. */
export function fetchModeDigests(modeId: string): Promise<ModeDigest[]> {
  return requestJson<ModeDigest[]>(`/v1/modes/${modeId}/digests`);
}

export function switchMode(
  modeId: string,
  secret?: string,
): Promise<{ ok: boolean }> {
  return requestJson<{ ok: boolean }>("/v1/mode/switch", {
    method: "POST",
    body: JSON.stringify({ modeId, ...(secret ? { secret } : {}) }),
  });
}

export function exitMode(secret?: string): Promise<{ ok: boolean }> {
  return requestJson<{ ok: boolean }>("/v1/mode/exit", {
    method: "POST",
    body: JSON.stringify(secret ? { secret } : {}),
  });
}

export function setVisionEngine(
  provider:
    | "none"
    | "gemini"
    | "zhipu"
    | "openai"
    | "mistral"
    | "groq"
    | "claude-sub",
): Promise<VisionStatus> {
  return requestJson<VisionStatus>("/v1/vision/engine", {
    method: "POST",
    body: JSON.stringify({ provider }),
  });
}

export async function uploadPhoto(blob: Blob): Promise<{ imageId: string }> {
  const response = await fetch("/v1/vision/upload", {
    method: "POST",
    credentials: "same-origin",
    headers: { "content-type": blob.type || "image/jpeg" },
    body: blob,
  });
  const body = (await response.json().catch(() => ({}))) as {
    imageId?: string;
    error?: string;
  };
  if (!response.ok || !body.imageId) {
    throw new Error(body.error ?? "Photo upload failed.");
  }
  return { imageId: body.imageId };
}

// Mark the objects in a stored photo: dots + names, drawn as an overlay. The
// server keeps them per image, so reopening the chat keeps the marks.
export function annotatePhoto(
  imageId: string,
  language: string,
): Promise<{ items: { name: string; x: number; y: number }[] }> {
  return requestJson<{ items: { name: string; x: number; y: number }[] }>(
    "/v1/vision/annotate",
    { method: "POST", body: JSON.stringify({ imageId, language }) },
  );
}

// Persist the Owner's corrected marks (edited on the confirm card).
export function saveAnnotations(
  imageId: string,
  items: { name: string; x: number; y: number }[],
): Promise<{ message: string }> {
  return requestJson<{ message: string }>("/v1/vision/annotations", {
    method: "PUT",
    body: JSON.stringify({ imageId, items }),
  });
}

// Document Reading: upload a PDF and learn its facts BEFORE anything is spent
// — the page count is what the M1 cost gate names.
// `lang` is not decoration: the server refuses this upload outright when
// Reading is switched off, and a PDF gives it no other clue which language to
// say so in.
export async function uploadDocument(
  file: File,
  lang: string,
): Promise<{
  documentId: string;
  name: string;
  pages: number;
  needsCostGate: boolean;
}> {
  const response = await fetch(`/v1/documents/upload?lang=${lang}`, {
    method: "POST",
    credentials: "same-origin",
    headers: {
      "content-type": "application/pdf",
      "x-document-name": encodeURIComponent(file.name),
    },
    body: file,
  });
  const body = (await response.json().catch(() => ({}))) as {
    documentId?: string;
    name?: string;
    pages?: number;
    needsCostGate?: boolean;
    error?: string;
  };
  if (!response.ok || !body.documentId) {
    const message = body.error ?? "That document could not be read.";
    showErrorToast(message);
    throw new Error(message);
  }
  return {
    documentId: body.documentId,
    name: body.name ?? file.name,
    pages: body.pages ?? 0,
    needsCostGate: body.needsCostGate ?? false,
  };
}

export async function describePhoto(blob: Blob, lang: string): Promise<string> {
  const response = await fetch(`/v1/vision/describe?lang=${lang}`, {
    method: "POST",
    credentials: "same-origin",
    headers: { "content-type": blob.type || "image/jpeg" },
    body: blob,
  });
  const body = (await response.json().catch(() => ({}))) as {
    text?: string;
    error?: string;
  };
  if (!response.ok) {
    throw new Error(body.error ?? "Photo analysis failed.");
  }
  return body.text ?? "";
}

// Same reason as uploadDocument: with Hearing switched off this comes back
// refused before a word has been transcribed, so the refusal has to be told
// which language the Owner reads.
export function dictionary(input:import("@vaenyx/contracts").TermAction){
  return requestJson<import("@vaenyx/contracts").VoiceTerm[]>("/v1/voice/terms",{method:"POST",body:JSON.stringify(input),signal:AbortSignal.timeout(15000)});
}

export async function transcribeAudio(
  blob: Blob,
  lang: string,
  probe?: VoiceProbe,
  signal?:AbortSignal,
  review?:"cloud"|"local",
): Promise<{ text: string; audioId: string }> {
  const response = await fetch(`/v1/voice/transcribe?dictation=1&lang=${lang}&review=${review??""}`, {
    signal:signal?AbortSignal.any([signal,AbortSignal.timeout(95000)]):undefined,
    method: "POST",
    credentials: "same-origin",
    headers: { "content-type": blob.type || "application/octet-stream", ...(probe ? voiceProbeHeader(probe) : {}) },
    body: blob,
  });
  const body = (await response.json().catch(() => ({}))) as {
    text?: string;
    audioId?: string;
    error?: string;
  };
  if (!response.ok || typeof body?.text !== "string" || body.error != null) {
    throw new Error(body?.error ?? "Transcription failed.");
  }
  return { text: body.text, audioId: body.audioId ?? "" };
}

export function disableAppProfile(profileId: string): Promise<AppProfile> {
  return requestJson<AppProfile>(`/v1/app-profiles/${profileId}/disable`, {
    method: "POST",
    body: JSON.stringify({}),
  });
}

export function enableAppProfile(profileId: string): Promise<AppProfile> {
  return requestJson<AppProfile>(`/v1/app-profiles/${profileId}/enable`, {
    method: "POST",
    body: JSON.stringify({}),
  });
}

export function deleteAppProfile(
  profileId: string,
): Promise<{ message: string }> {
  return requestJson<{ message: string }>(`/v1/app-profiles/${profileId}`, {
    method: "DELETE",
  });
}

export function fetchMemories(): Promise<ProjectMemory[]> {
  return requestJson<ProjectMemory[]>("/v1/memories");
}

export function createMemory(
  input: CreateProjectMemoryRequest,
): Promise<ProjectMemory> {
  return requestJson<ProjectMemory>("/v1/memories", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function updateMemory(
  memoryId: string,
  input: UpdateProjectMemoryRequest,
): Promise<ProjectMemory> {
  return requestJson<ProjectMemory>(`/v1/memories/${memoryId}`, {
    method: "PUT",
    body: JSON.stringify(input),
  });
}

export async function deleteMemory(memoryId: string): Promise<void> {
  await requestJson<{ message: string }>(`/v1/memories/${memoryId}`, {
    method: "DELETE",
  });
}

export function fetchAuditEvents(): Promise<AuditEvent[]> {
  return requestJson<AuditEvent[]>("/v1/guard/audit");
}

export function fetchGlossary(lang: string): Promise<{ markdown: string }> {
  return requestJson<{ markdown: string }>(
    `/v1/help/glossary?lang=${encodeURIComponent(lang)}`,
  );
}

// The user manual. English is the authoritative copy; the server falls back to
// it if a translation is missing, so the page is never blank.
export function fetchManual(lang: string): Promise<{ markdown: string }> {
  return requestJson<{ markdown: string }>(
    `/v1/help/manual?lang=${encodeURIComponent(lang)}`,
  );
}

export function fetchLibraryMethods(): Promise<LibraryMethodSummary[]> {
  return requestJson<LibraryMethodSummary[]>("/v1/methods");
}

export function fetchRoutineShelf(): Promise<{removedIds: string[]}> {
  return requestJson("/v1/library/routine-shelf");
}
export function updateRoutineShelf(ids: string[], removed: boolean): Promise<{removedIds: string[]}> {
  return requestJson("/v1/library/routine-shelf", {
    method: "POST", body: JSON.stringify({ids, removed}),
  });
}

export function fetchLibraryRoutines(): Promise<LibraryRoutineSummary[]> {
  return requestJson<LibraryRoutineSummary[]>("/v1/routines");
}

export function planRoutine(description: string): Promise<RoutinePlan> {
  return requestJson<RoutinePlan>("/v1/routines/plan", {
    method: "POST",
    body: JSON.stringify({ description }),
  });
}

export function createRoutine(plan: RoutinePlan): Promise<LibraryRoutine> {
  return requestJson<LibraryRoutine>("/v1/routines", {
    method: "POST",
    body: JSON.stringify(plan),
  });
}

// ── Edit Routine v1 ────────────────────────────────────────────────────────

export interface RoutineEditStepDetail {
  stepId: string;
  from: "journal" | "previous" | "static";
  value?: unknown;
  method: {
    id: string;
    name: string;
    origin: "self" | "community";
    version: string;
    recipe: string;
    inputSchema: unknown;
    outputSchema: unknown;
    manifest: unknown;
    contentHash: string;
  } | null;
}

export interface RoutineEditDraft {
  routine: LibraryRoutine;
  steps: RoutineEditStepDetail[];
  editable: boolean;
}

export interface RoutineEditSaveResult {
  unchanged: boolean;
  routine: LibraryRoutine;
  createdMethodIds: string[];
  behaviourChanged: boolean;
  staleTokens: number;
  publishedStale: boolean;
}

export interface RoutineEditProposal {
  proposed: RoutineEditSaveRequest;
  summary: string;
  recipeDiffs: {
    stepId: string;
    methodName: string;
    diff: { kind: "same" | "added" | "removed"; text: string }[];
  }[];
  unchanged: boolean;
}

export interface RoutineEditTestResult {
  steps: {
    stepId: string;
    methodId: string;
    output: unknown;
    outputValid: boolean;
  }[];
  output: unknown;
  outputValid: boolean;
  webSearchUsed: boolean;
  annotations?: ImageAnnotationItem[];
}

export function fetchRoutineEditDraft(id: string): Promise<RoutineEditDraft> {
  return requestJson<RoutineEditDraft>(`/v1/routines/${id}/edit`);
}

export function proposeRoutineEditDraft(
  id: string,
  request: string,
): Promise<RoutineEditProposal> {
  return requestJson<RoutineEditProposal>(`/v1/routines/${id}/edit/draft`, {
    method: "POST",
    body: JSON.stringify({ request }),
  });
}

export function testRoutineEdit(
  id: string,
  input: RoutineEditTestRequest,
): Promise<RoutineEditTestResult> {
  return requestJson<RoutineEditTestResult>(`/v1/routines/${id}/edit/test`, {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function saveRoutineEditDraft(
  id: string,
  body: RoutineEditSaveRequest,
): Promise<RoutineEditSaveResult> {
  return requestJson<RoutineEditSaveResult>(`/v1/routines/${id}`, {
    method: "PUT",
    body: JSON.stringify(body),
  });
}

// The result of an owner-initiated Routine run (shape mirrors the server's
// RoutineRunResult; output is the final structured result).
export interface RoutineRunResult {
  routineId: string;
  journalEntry: RoutineJournalEntry | null;
  galleryItem: RoutineGalleryItem | null;
  steps: {
    stepId: string;
    methodId: string;
    output: unknown;
    outputValid: boolean;
  }[];
  output: unknown;
  outputValid: boolean;
  webSearchUsed: boolean;
}

// ── Library v2 distribution (④): the community catalogue (served via Cloudflare,
// proxied by our server so the browser never calls the CDN cross-origin). ──────
export function fetchCatalogue(): Promise<CatalogueIndex> {
  return requestJson<CatalogueIndex>("/v1/library/catalogue");
}

export function installRoutineFromCatalogue(
  routineId: string,
  version: string,
): Promise<InstallRoutineResponse> {
  return requestJson<InstallRoutineResponse>("/v1/library/catalogue/install", {
    method: "POST",
    body: JSON.stringify({ routineId, version }),
  });
}

export function installMethodFromCatalogue(
  methodId: string,
  version: string,
): Promise<LibraryMethod> {
  return requestJson<LibraryMethod>("/v1/library/catalogue/install-method", {
    method: "POST",
    body: JSON.stringify({ methodId, version }),
  });
}

// Record a legal acknowledgement / consent choice (copy pack clause 2.3).
export function recordLegalAck(input: {
  keyName: string;
  copyVersion: string;
  language: string;
  choice?: string;
}): Promise<{ ok: boolean }> {
  return requestJson<{ ok: boolean }>("/v1/legal/acknowledge", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

// The local flywheel: corrections an app sent back, and keeping one as an
// example. Reading is free; keeping is always the Owner's explicit act.
export function fetchCorrections(
  methodId: string,
): Promise<CorrectionsResponse> {
  return requestJson<CorrectionsResponse>(
    `/v1/library/methods/${encodeURIComponent(methodId)}/corrections`,
  );
}

// The flywheel's outbound queue (Part K): what is waiting to go to a Method's
// publisher, and the window in which it can be pulled back.
export interface FlywheelItem {
  id: string;
  methodId: string;
  // Exactly what would be sent — the de-identified pair, byte for byte. Shown
  // in full on request: "a preview of what would be sent" that only counts the
  // changes is not a preview, it is a reassurance.
  input: unknown;
  output: unknown;
  note: string | null;
  redactions: number;
  // What the stripper thought it found ("email", "phone"...). Never the
  // original fragments: those are the thing being protected.
  redactionKinds: string[];
  sensitive: boolean;
  // A held item the Owner has already read in full and allowed (G4).
  released: boolean;
  createdAt: string;
  sendAfter: string;
}

export interface FlywheelState {
  mode: "automatic" | "review-each" | "off";
  activated: boolean;
  windowHours: number;
  contributorId: string;
  configured: boolean;
  items: FlywheelItem[];
}

export function fetchFlywheel(): Promise<FlywheelState> {
  return requestJson<FlywheelState>("/v1/flywheel");
}

// G4 — the Owner allowing ONE held item, having read it. There is deliberately
// no call that answers this in advance for a whole category.
export function allowFlywheelItem(id: string): Promise<{ ok: boolean }> {
  return requestJson<{ ok: boolean }>(
    `/v1/flywheel/${encodeURIComponent(id)}/allow`,
    { method: "POST" },
  );
}

export function withdrawFlywheelItem(id: string): Promise<{ ok: boolean }> {
  return requestJson<{ ok: boolean }>(
    `/v1/flywheel/${encodeURIComponent(id)}/withdraw`,
    { method: "POST" },
  );
}

// The Free-option lines and their refresh: the stored answer is the Owner's own
// model's, labelled with its name and date — never blended into the shipped,
// hand-verified lines.
export interface FreePickItem {
  text: string;
  checkedAt: string;
  source: string;
}

export interface FreePicksState {
  items: {
    voiceIn?: FreePickItem;
    voiceOut?: FreePickItem;
    vision?: FreePickItem;
    image?: FreePickItem;
  };
}

export function fetchFreePicks(): Promise<FreePicksState> {
  return requestJson<FreePicksState>("/v1/free-picks");
}

// The capability switches: the ceiling every Method, mode and Token sits under.
export interface CapabilityCeiling {
  /** The machine's own switches. What the Capabilities card writes, and what an
   *  app key's grant is measured against — both facts about the instance. */
  global: Record<string, boolean>;
  /** `global` ∩ the mode THIS session is in: what the caller may do right now.
   *  Anything the browser performs by itself — device text-to-speech is the one
   *  that never sends a request — has to gate on this and not on `global`, or
   *  a mode's switch reaches nothing. */
  session: Record<string, boolean>;
  vocabulary: string[];
  implemented: Record<string, boolean>;
  /** Never grantable to an app key, whatever anyone ticks. */
  neverViaToken: string[];
  /** Grantable to an app key, but only as its own deliberate approval. */
  needsOwnTokenApproval: string[];
  /** How many Methods declared each capability — shown on the row so the
   *  consequence of switching it off is visible before it is switched. */
  usedByMethods: Record<string, number>;
}

export function fetchCapabilities(): Promise<CapabilityCeiling> {
  return requestJson("/v1/capabilities");
}

// `lang` rides along because this route can refuse — a session inside a mode
// may not touch the ceiling — and the refusal is read by the Owner.
export function updateCapabilities(
  changes: Record<string, boolean>,
  lang: string,
): Promise<Record<string, boolean>> {
  return requestJson(`/v1/capabilities?lang=${lang}`, {
    method: "PUT",
    body: JSON.stringify(changes),
  });
}

// WHAT ONE MODE MAY DO — the middle layer. The answer carries the instance's
// own switches alongside the mode's, because a mode can only ever narrow: a
// capability switched off for the whole instance has to show as unavailable in
// the mode rather than as a switch that would quietly change nothing.
export function fetchModeCapabilities(
  modeId: string,
): Promise<ModeCapabilities> {
  return requestJson<ModeCapabilities>(
    `/v1/capabilities/modes/${encodeURIComponent(modeId)}`,
  );
}

// A CHANGE SET, never the whole list: the screen sends the switch that was just
// flipped, so a screen that went stale cannot silently undo whatever changed
// underneath it. `lang` rides along because this route refuses in words the
// Owner reads — a mode may not be given what the instance has switched off.
export function updateModeCapabilities(
  modeId: string,
  changes: Record<string, boolean>,
  lang: string,
): Promise<ModeCapabilities> {
  return requestJson<ModeCapabilities>(
    `/v1/capabilities/modes/${encodeURIComponent(modeId)}?lang=${lang}`,
    { method: "PUT", body: JSON.stringify(changes) },
  );
}

// The folders "Files on this machine" may look in — a second decision after
// the switch, and empty until the Owner names one. The server answers with the
// list it actually stored plus anything it would not take, so the screen never
// shows a folder that was refused.
export interface CapabilityFolders {
  folders: string[];
  rejected: { folder: string; reason: string }[];
}

export function fetchCapabilityFolders(): Promise<{ folders: string[] }> {
  return requestJson("/v1/capabilities/folders");
}

export function updateCapabilityFolders(
  folders: string[],
  lang: string,
): Promise<CapabilityFolders> {
  return requestJson(`/v1/capabilities/folders?lang=${lang}`, {
    method: "PUT",
    body: JSON.stringify({ folders }),
  });
}

// The waiting list (copy pack N3), written only after the Owner has been asked
// and said yes. Never called on the way past a refusal — that is the whole
// point of it being a separate request.
export function recordCapabilityWanted(
  capabilities: string[],
  lang: string,
): Promise<{ counted: string[] }> {
  return requestJson(`/v1/capabilities/wanted?lang=${lang}`, {
    method: "POST",
    body: JSON.stringify({ capabilities }),
  });
}

// Really do this one capability, once, and say what happened. The path is
// "capability-test" and not "capabilities/…/test" on purpose: the SAVED_TOAST
// rule above matches /v1/capabilities by prefix, so the second shape would pop
// "Saved" over the test result on every press.
export function runCapabilityTest(
  capability: string,
  lang: string,
  /** Which side of the row to test; that side runs alone. */
  side?: "primary" | "backup",
  candidate?: string,
  draft?: EngineChoiceValue,
  researchSlot?: string,
): Promise<CapabilityTestResult> {
  return requestJson<CapabilityTestResult>(
    `/v1/capability-test/${encodeURIComponent(capability)}?lang=${encodeURIComponent(lang)}${side ? `&side=${side}` : ""}${candidate ? "&candidate=" + encodeURIComponent(candidate) : ""}`,
    { method: "POST", body: JSON.stringify(draft ? {draft, researchSlot} : {}) },
  );
}

// THE SUBSCRIPTION DOOR. The Owner's own view of it: what it is set to, whether
// each subscription is signed in, and what it has been asked to do lately.
// This month's spend, per app and engine — the page that answers "which app
// grew the bill". Owner-only.
export function fetchRelayUsage(appId?: string): Promise<RelayUsageResponse> {
  const query = appId === undefined ? "" : "?appId=" + encodeURIComponent(appId);
  return requestJson<RelayUsageResponse>("/v1/relay/usage" + query, { cache: "no-store" });
}

export function fetchRelay(): Promise<RelayPanel> {
  return requestJson<RelayPanel>("/v1/relay");
}

export function updateRelaySettings(
  changes: Partial<RelaySettings>,
): Promise<RelaySettings> {
  return requestJson<RelaySettings>("/v1/relay/settings", {
    method: "PUT",
    body: JSON.stringify(changes),
  });
}

// A real call down the engine being looked at — not a config read, not a
// vendor page, not the model's own opinion of itself.
export function testRelayEngine(
  engine: "openai-cli" | "claude-cli",
): Promise<RelayTestResult> {
  return requestJson<RelayTestResult>("/v1/relay/test", {
    method: "POST",
    body: JSON.stringify({ engine }),
  });
}

export function refreshFreePicks(): Promise<FreePicksState> {
  return requestJson<FreePicksState>("/v1/free-picks/refresh", {
    method: "POST",
    body: JSON.stringify({}),
  });
}

// The picture-MAKING engine. Separate from the vision slot above, which reads
// pictures: the two are rarely the same model.
export function fetchImageEngine(): Promise<VisionStatus> {
  return requestJson<VisionStatus>("/v1/images/engine");
}

// WHICH connected backend draws — the Drawing row's answer and nothing else.
// No key travels with it: connecting Workers AI is `connectWorkersAi` below,
// because one call that did both re-pointed this row every time a token was
// saved, over whatever the Owner had chosen.
export function setImageEngineChoice(
  provider: "none" | "workersai" | "gemini" | "openai" | "zhipu",
): Promise<VisionStatus> {
  return requestJson<VisionStatus>("/v1/images/engine", {
    method: "POST",
    body: JSON.stringify({ provider }),
  });
}

// Cloudflare Workers AI: the one provider connected with a token AND an account
// id, verified against Cloudflare before it is stored. Either field may be left
// empty on an already-connected card — the stored value stands in — so a wrong
// account id can be corrected without re-pasting the token. Answers with the
// whole provider list, like every other connect.
export function connectWorkersAi(
  apiKey?: string,
  accountId?: string,
): Promise<{ providers: ModelProviderInfo[] }> {
  return requestJson<{ providers: ModelProviderInfo[] }>(
    "/v1/models/workersai",
    {
      method: "POST",
      body: JSON.stringify({
        ...(apiKey ? { apiKey } : {}),
        ...(accountId ? { accountId } : {}),
      }),
    },
  );
}

// One Routine in full — what it does, step by step — so the Library can
// explain it before the Owner commits to a chat with it.
export function fetchLibraryRoutine(id: string): Promise<LibraryRoutine> {
  return requestJson<LibraryRoutine>(
    `/v1/library/routines/${encodeURIComponent(id)}`,
  );
}

// Agent Skill interoperability (copy pack Part L). The wording is binding:
// Vaenyx IMPORTS THE INSTRUCTIONS FROM A SKILL and lists what was dropped.
// Never "Skill compatible", never "runs Skills" (L4 / ToS 11.5).
export function previewSkillImport(
  input: PreviewSkillRequest,
): Promise<SkillImportPreviewResponse> {
  return requestJson<SkillImportPreviewResponse>("/v1/skills/preview", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function importSkill(
  input: ImportSkillRequest,
): Promise<ImportSkillResponse> {
  return requestJson<ImportSkillResponse>("/v1/skills/import", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function exportMethodAsSkill(
  methodId: string,
): Promise<ExportSkillResponse> {
  return requestJson<ExportSkillResponse>(
    `/v1/methods/${encodeURIComponent(methodId)}/skill-export`,
  );
}

export function fetchMethodExamples(
  methodId: string,
): Promise<MethodExamplesResponse> {
  return requestJson<MethodExamplesResponse>(
    `/v1/library/methods/${encodeURIComponent(methodId)}/examples`,
  );
}

export function deleteMethodExample(
  methodId: string,
  file: string,
): Promise<{ exampleCount: number }> {
  return requestJson<{ exampleCount: number }>(
    `/v1/library/methods/${encodeURIComponent(methodId)}/examples/${encodeURIComponent(file)}`,
    { method: "DELETE" },
  );
}

export function adoptCorrection(
  methodId: string,
  input: AdoptCorrectionRequest,
): Promise<AdoptCorrectionResponse> {
  return requestJson<AdoptCorrectionResponse>(
    `/v1/library/methods/${encodeURIComponent(methodId)}/examples`,
    { method: "POST", body: JSON.stringify(input) },
  );
}

// The operator's publishing pause. Reports available: false for anyone the
// publish service does not recognise as an operator.
export function fetchPublishPause(): Promise<PublishPauseState> {
  return requestJson<PublishPauseState>("/v1/publish/pause");
}

export interface AiReportReceipt {
  id: string;
  category: string;
  detail: string;
  language: string;
  noticeVersion: string;
  receivedAt: string;
}

export function fetchAiReports(before?: string): Promise<{ reports: AiReportReceipt[] }> {
  const query = before ? `?before=${encodeURIComponent(before)}` : "";
  return requestJson<{ reports: AiReportReceipt[] }>(`/v1/publish/ai-reports${query}`);
}

export function setPublishPause(paused: boolean): Promise<PublishPauseState> {
  return requestJson<PublishPauseState>("/v1/publish/pause", {
    method: "POST",
    body: JSON.stringify({ paused }),
  });
}

// Editing a Method's recipe from chat (copy pack B4). Two calls, never one:
// the draft only proposes and returns the difference, and nothing is written
// until the Owner has seen what changed and approved it.
export function draftRecipeEdit(
  methodId: string,
  request: string,
): Promise<RecipeEditDraft> {
  return requestJson<RecipeEditDraft>(
    `/v1/methods/${encodeURIComponent(methodId)}/recipe/draft`,
    { method: "POST", body: JSON.stringify({ request }) },
  );
}

// forkName is only read when the Method came from the community: the server
// never edits somebody else's Method in place, it makes this household's copy
// under this name and leaves the original installed.
export function updateMethodRecipe(
  methodId: string,
  recipe: string,
  forkName?: string,
): Promise<UpdateRecipeResponse> {
  return requestJson<UpdateRecipeResponse>(
    `/v1/methods/${encodeURIComponent(methodId)}/recipe`,
    {
      method: "PUT",
      body: JSON.stringify(forkName ? { recipe, forkName } : { recipe }),
    },
  );
}

// The A3 sharing card's answer. A plain local setting, kept off the
// acknowledgement path on purpose: sharing does not exist in this release, so
// this is interest, never consent.
export function setSharingPreference(
  choice: "interested" | "not-interested",
): Promise<{ ok: boolean }> {
  return requestJson<{ ok: boolean }>("/v1/legal/sharing-preference", {
    method: "POST",
    body: JSON.stringify({ choice }),
  });
}

// The signed-in Owner's recorded legal acknowledgements (latest row per key).
export function fetchLegalAcks(): Promise<LegalAcknowledgement[]> {
  return requestJson<LegalAcknowledgementsResponse>(
    "/v1/legal/acknowledgements",
  ).then((response) => response.acknowledgements);
}

// An A-class legal document as operative text (Notes-for-Operator stripped).
export function fetchLegalDocument(
  name: string,
  lang: string,
): Promise<{ markdown: string }> {
  return requestJson<{ markdown: string }>(
    `/v1/legal/documents/${encodeURIComponent(name)}?lang=${encodeURIComponent(
      lang,
    )}`,
  );
}

export function fetchLibraryMethod(id: string): Promise<LibraryMethod> {
  return requestJson<LibraryMethod>(`/v1/methods/${encodeURIComponent(id)}`);
}

export function draftMethod(description: string): Promise<MethodDraft> {
  return requestJson<MethodDraft>("/v1/methods/draft", {
    method: "POST",
    body: JSON.stringify({ description }),
  });
}

export interface DraftRunResult {
  output: unknown;
  outputValid: boolean;
  raw: string;
  webSearchUsed: boolean;
}

export function testDraftMethod(
  draft: MethodDraft,
  input: unknown,
): Promise<DraftRunResult> {
  return requestJson<DraftRunResult>("/v1/methods/draft/test", {
    method: "POST",
    body: JSON.stringify({ draft, input }),
  });
}

export function createMethod(draft: MethodDraft): Promise<LibraryMethod> {
  return requestJson<LibraryMethod>("/v1/methods", {
    method: "POST",
    body: JSON.stringify(draft),
  });
}

export function renameMethod(id: string, name: string): Promise<LibraryMethod> {
  return requestJson<LibraryMethod>(
    `/v1/methods/${encodeURIComponent(id)}/rename`,
    { method: "POST", body: JSON.stringify({ name }) },
  );
}

export function setMethodTags(
  id: string,
  tags: string[],
): Promise<LibraryMethod> {
  return requestJson<LibraryMethod>(
    `/v1/methods/${encodeURIComponent(id)}/tags`,
    { method: "POST", body: JSON.stringify({ tags }) },
  );
}

export function renameMethodTag(
  from: string,
  to: string,
): Promise<RenameMethodTagResponse> {
  return requestJson<RenameMethodTagResponse>("/v1/methods/tags/rename", {
    method: "POST",
    body: JSON.stringify({ from, to }),
  });
}

// `lang` rides along because a run can come back having been refused one of the
// capabilities the Method declared, and that sentence is read by the Owner.
export function testRunMethod(
  id: string,
  input: unknown,
  lang: string,
): Promise<RunMethodResponse> {
  return requestJson<RunMethodResponse>(
    `/v1/methods/${encodeURIComponent(id)}/test-run?lang=${lang}`,
    { method: "POST", body: JSON.stringify({ input }) },
  );
}

export function createProject(input: CreateProjectRequest): Promise<Project> {
  return requestJson<Project>("/v1/projects", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function updateProject(
  projectId: string,
  input: UpdateProjectRequest,
): Promise<Project> {
  return requestJson<Project>(`/v1/projects/${projectId}`, {
    method: "PUT",
    body: JSON.stringify(input),
  });
}

// H-016 · lines from automatic Project rewrites waiting in this Mode's Inbox.
export function fetchProjectInstructionHolds(): Promise<ProjectInstructionHold[]> {
  return requestJson<ProjectInstructionHold[]>("/v1/projects/instruction-holds");
}

export function answerProjectInstructionHold(
  holdId: string,
  approve: boolean,
): Promise<{ ok: boolean }> {
  return requestJson<{ ok: boolean }>(
    `/v1/projects/instruction-holds/${encodeURIComponent(holdId)}/${approve ? "approve" : "reject"}`,
    { method: "POST" },
  );
}

// H-016 · put the previous automatic document back, in one action.
export function restoreProjectInstructions(projectId: string): Promise<Project> {
  return requestJson<Project>(
    `/v1/projects/${encodeURIComponent(projectId)}/instructions/restore`,
    { method: "POST" },
  );
}

export function updateProjectInstructions(
  projectId: string,
  input: UpdateProjectInstructionsRequest,
): Promise<Project> {
  return requestJson<Project>(`/v1/projects/${projectId}/instructions`, {
    method: "PUT",
    body: JSON.stringify(input),
  });
}

export function fetchSettings(): Promise<InstanceSettings> {
  return requestJson<InstanceSettings>("/v1/settings");
}

export function updateSettings(
  input: UpdateInstanceSettingsRequest,
): Promise<InstanceSettings> {
  return requestJson<InstanceSettings>("/v1/settings", {
    method: "PUT",
    body: JSON.stringify(input),
  });
}

export function testForgeConnection(): Promise<ForgeConnectionTestResult> {
  return requestJson<ForgeConnectionTestResult>("/v1/settings/forge-test", {
    method: "POST",
    body: JSON.stringify({}),
  });
}

export function testChatConnection(
  input: ChatConnectionTestRequest,
): Promise<ChatConnectionTestResult> {
  return requestJson<ChatConnectionTestResult>("/v1/settings/chat-test", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

// The last main-model test on record (which model, when, what the engine
// reported) — so the card shows it before anyone presses anything.
export function fetchLastChatTest(): Promise<{
  last: ChatConnectionTestResult | null;
}> {
  return requestJson<{ last: ChatConnectionTestResult | null }>(
    "/v1/settings/chat-test/last",
  );
}

// A capability's pair: who does this job, and the stand-in the Owner picked
// for when that one cannot answer at all. One shape for every capability.
export interface EngineChoiceValue {
  effort?: ReasoningEffort;
  provider: string;
  model?: string;
}

export interface EnginePairValue {
  tests?: Record<string, { at: string; passed: boolean }>;
  slot: string;
  /** Already resolved: a side that follows the main model carries the main
   *  model's real provider here, and says so in `follows`. */
  primary: EngineChoiceValue | null;
  backup: EngineChoiceValue | null;
  follows?: { primary: boolean; backup: boolean };
}

// Find → Test → Use (2026-09-05): the models each backend has been tested
// and adopted with. The pickers offer these; Models is where one earns its
// place with a real answer.
export interface ModelAdmissionTestValue {
  effort?: ReasoningEffort;
  status: "ok" | "failed";
  requestedModel: string;
  model: string | null;
  modelReportedByEngine: boolean;
  message: string;
  durationMs: number;
  timestamp: string;
}

export interface AdoptedModelValue {
  id: string;
  adoptedAt: string;
  test: ModelAdmissionTestValue | null;
}

export interface AdoptedModelsValue {
  adopted: Record<string, AdoptedModelValue[]>;
  archived?: Record<string, string[]>;
  tests: Record<string, Record<string, ModelAdmissionTestValue>>;
}

export function fetchAdoptedModels(): Promise<AdoptedModelsValue> {
  return requestJson<AdoptedModelsValue>("/v1/models/adopted");
}

/** One real call on one model of one account; the answer says what the
 *  engine reported and how long it took. */
export function testProviderModel(
  id: string,
  model: string,
  join = false,
  effort?: ReasoningEffort,
): Promise<ModelAdmissionTestValue> {
  return requestJson<ModelAdmissionTestValue>(
    `/v1/models/providers/${encodeURIComponent(id)}/models/test`,
    { method: "POST", body: JSON.stringify({ model, effort, ...(join ? { join } : {}) }) },
  );
}

export function adoptProviderModel(
  id: string,
  model: string,
): Promise<AdoptedModelsValue> {
  return requestJson<AdoptedModelsValue>(
    `/v1/models/providers/${encodeURIComponent(id)}/models/adopt`,
    { method: "POST", body: JSON.stringify({ model }) },
  );
}

export function unadoptProviderModel(
  id: string,
  model: string,
): Promise<AdoptedModelsValue> {
  return requestJson<AdoptedModelsValue>(
    `/v1/models/providers/${encodeURIComponent(id)}/models/unadopt`,
    { method: "POST", body: JSON.stringify({ model }) },
  );
}

export function subscriptionBackupPolicy(enabled?: boolean) {
  return requestJson<{enabled: boolean}>("/v1/engines/text/backup-policy", enabled === undefined
    ? {} : {method:"POST", body:JSON.stringify({enabled})});
}

export function fetchEnginePair(slot: string): Promise<EnginePairValue> {
  return requestJson<EnginePairValue>(
    `/v1/engines/${encodeURIComponent(slot)}`,
  );
}

export function setEngineChoice(
  slot: string,
  which: "primary" | "backup",
  choice: EngineChoiceValue | null,
  allowRemoteBackup = false,
): Promise<EnginePairValue> {
  return requestJson<EnginePairValue>(
    `/v1/engines/${encodeURIComponent(slot)}`,
    { method: "POST", body: JSON.stringify({ which, choice, ...(allowRemoteBackup ? {allowRemoteBackup} : {}) }) },
  );
}

/** The folders this machine really has, offered by name so the Owner does not
 *  have to type an absolute path from memory. */
/** The Settings language switch, told to the server so its own sentences
 *  (push notifications above all) follow the Owner's language. */
export function setAppLanguage(
  language: "en" | "zh",
): Promise<{ ok: boolean }> {
  return requestJson<{ ok: boolean }>("/v1/system/language", {
    method: "POST",
    body: JSON.stringify({ language }),
  });
}

export function fetchFolderSuggestions(
  lang: string,
): Promise<{ folders: { label: string; path: string }[] }> {
  return requestJson<{ folders: { label: string; path: string }[] }>(
    `/v1/capabilities/folders/suggestions?lang=${encodeURIComponent(lang)}`,
  );
}

export interface FolderBrowse {
  path: string;
  parent: string | null;
  entries: { name: string; path: string }[];
}

/** Walk this machine's folders to choose one. Directories only. */
export function browseFolders(path: string): Promise<FolderBrowse> {
  return requestJson<FolderBrowse>(
    `/v1/capabilities/folders/browse?path=${encodeURIComponent(path)}`,
  );
}

// A mode's own voice, re-exported for the mode editor.
export type { ModeVoice } from "@vaenyx/contracts";

// Household modules keep source reading separate from generating a saved result.
export function readHouseholdSource(
  assetId: string,
  kind: "image" | "document",
  language: "en" | "zh",
  signal?: AbortSignal,
) {
  return requestJson<{
    text: string;
    annotations: import("@vaenyx/contracts").ImageAnnotationItem[];
    engineNote: string;
  }>("/v1/household/sources/read", {
    method: "POST",
    ...(signal?{signal}:{}),
    body: JSON.stringify({ assetId, kind, language }),
  });
}

export interface AppApiProvider {id:string;name:string;engine:string;connected:boolean;revision:string|null;connected_at:string|null;capabilities:string[]}
export const fetchAppApiProviders=(profile:string)=>requestJson<{providers:AppApiProvider[]}>("/v1/app-profiles/"+encodeURIComponent(profile)+"/api-providers");
export const connectAppApiProvider=(profile:string,input:{provider:string;api_key:string;expected_revision:string|null})=>requestJson("/v1/app-profiles/"+encodeURIComponent(profile)+"/api-providers",{method:"POST",body:JSON.stringify(input)});
export const disconnectAppApiProvider=(profile:string,provider:string,revision:string)=>requestJson("/v1/app-profiles/"+encodeURIComponent(profile)+"/api-providers/"+encodeURIComponent(provider),{method:"DELETE",body:JSON.stringify({expected_revision:revision})});

export interface AppRelayChoice {engine:string;model:string;effort?:string}
export interface AppRelayRouting {revision:string|null;primary:AppRelayChoice|null;overrides:Record<string,AppRelayChoice>}
export interface AppRelayProof {engine:string;model:string;capability:string;effort:string|null;ok:boolean;reason:string|null;at:string}
export const fetchAppRelayProofs=(profile:string)=>requestJson<{proofs:AppRelayProof[]}>("/v1/app-profiles/"+encodeURIComponent(profile)+"/relay-model-proofs");
export interface AppRelayCatalogue {engines:{engine:string;catalogue_status:string;unavailable_reason:string|null;models:{id:string;display_name:string;selectable:boolean;efforts:string[];verified:Omit<AppRelayProof,"engine"|"model">[]}[]}[]}
export const fetchAppRelayRouting=(profile:string)=>requestJson<AppRelayRouting>("/v1/app-profiles/"+encodeURIComponent(profile)+"/relay-routing");
export const saveAppRelayRouting=(profile:string,body:AppRelayRouting)=>requestJson<AppRelayRouting>("/v1/app-profiles/"+encodeURIComponent(profile)+"/relay-routing",{method:"PUT",body:JSON.stringify(body)});
export const fetchAppRelayModels=(profile:string)=>requestJson<AppRelayCatalogue>("/v1/app-profiles/"+encodeURIComponent(profile)+"/relay-models");
export const testAppRelayModel=(profile:string,body:AppRelayChoice&{capability:string})=>requestJson<{status:string;unavailable_reason:string|null}>("/v1/app-profiles/"+encodeURIComponent(profile)+"/relay-models/test",{method:"POST",body:JSON.stringify(body)});
