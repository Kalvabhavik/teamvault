export type ApiErrorCode =
  | "VALIDATION_ERROR"
  | "UNAUTHORIZED"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "CONFLICT"
  | "RATE_LIMITED"
  | "INTERNAL_ERROR";

export interface ApiErrorResponse {
  error: {
    code: ApiErrorCode | string;
    message: string;
    details?: Record<string, unknown>;
  };
}

export interface UserOut {
  id: string;
  email: string;
  display_name: string;
  created_at: string;
}

export interface AuthResponse {
  access_token: string;
  token_type: "bearer";
  user: UserOut;
}

export interface RegisterRequest {
  email: string;
  password: string;
  display_name: string;
}

export interface LoginRequest {
  email: string;
  password: string;
}

export type TeamRole = "admin" | "member";

export interface TeamOut {
  id: string;
  name: string;
  slug: string;
  role: TeamRole;
  created_at: string;
}

export interface TeamListResponse {
  teams: TeamOut[];
}

export interface CreateTeamRequest {
  name: string;
  slug?: string;
}

export interface AddTeamMemberRequest {
  email: string;
  role: TeamRole;
}

export interface TeamMemberOut {
  team_id: string;
  user_id: string;
  email: string;
  display_name: string;
  role: TeamRole;
}

export type DocumentVisibility = "public" | "private";
export type DocumentStatus = "PENDING" | "INDEXING" | "READY" | "FAILED";

export interface DocumentOut {
  id: string;
  team_id: string;
  owner_id: string;
  owner_name: string;
  title: string;
  filename: string;
  content_type?: string;
  file_size_bytes?: number;
  visibility: DocumentVisibility;
  discoverable: boolean;
  status: DocumentStatus;
  sha256: string;
  page_count: number | null;
  chunk_count: number;
  error_message?: string | null;
  created_at: string;
  updated_at: string;
}

export interface DocumentUploadResponse extends DocumentOut {
  deduplicated: boolean;
}

export interface DocumentListResponse {
  documents: DocumentOut[];
  total: number;
}

export interface UpdateVisibilityRequest {
  visibility: DocumentVisibility;
  discoverable: boolean;
}

export interface DocumentStatusResponse {
  id: string;
  status: DocumentStatus;
  page_count: number | null;
  chunk_count: number;
  error_message?: string | null;
  updated_at: string;
}

export type PipelineStage =
  | "decomposing"
  | "authorizing"
  | "retrieving"
  | "reranking"
  | "grading"
  | "rewriting"
  | "synthesizing";

export type CRAGGrade = "CORRECT" | "AMBIGUOUS" | "INSUFFICIENT";

export type LockedRequestStatus = "NONE" | "PENDING" | "APPROVED" | "DENIED";

export interface ChatHistoryTurn {
  role: "user" | "assistant";
  content: string;
}

export interface QAQueryRequest {
  team_id: string;
  query: string;
  top_k?: number;
  conversation_id?: string | null;
  history?: ChatHistoryTurn[];
}

export interface QAStatusEvent {
  stage: PipelineStage;
  message: string;
}

export interface QATokenEvent {
  text: string;
}

export interface CitationItem {
  doc_id: string;
  title: string;
  chunk_id: string;
  page_number?: number | null;
  section_title?: string | null;
  snippet: string;
  score?: number;
}

export interface QACitationsEvent {
  citations: CitationItem[];
}

export interface LockedDocumentItem {
  doc_id: string;
  title: string;
  owner_id: string;
  owner_name: string;
  request_status: LockedRequestStatus;
}

export interface QALockedDocumentsEvent {
  locked_documents: LockedDocumentItem[];
}

export interface QACragMetaEvent {
  grade: CRAGGrade;
  rewritten_query: string | null;
  allowed_doc_count: number;
  retrieved_chunk_count: number;
  reranked_chunk_count: number;
  latency_ms: number;
  trace_id: string | null;
}

export interface QADoneEvent {
  query_id: string;
  finished_at: string;
}

export interface QAErrorEvent {
  code: string;
  message: string;
}

export type AccessRequestStatus =
  | "PENDING"
  | "APPROVED"
  | "DENIED"
  | "EXPIRED"
  | "REVOKED";

export interface CreateAccessRequest {
  doc_id: string;
  reason?: string | null;
}

export interface DecideAccessRequest {
  decision: "approve" | "deny";
  expires_in_hours?: number | null;
}

export interface AccessRequestOut {
  id: string;
  doc_id: string;
  doc_title: string;
  team_id: string;
  requester_id: string;
  requester_name: string;
  owner_id: string;
  owner_name: string;
  reason: string | null;
  status: AccessRequestStatus;
  expires_at: string | null;
  decided_at: string | null;
  created_at: string;
}

export interface AccessRequestListResponse {
  requests: AccessRequestOut[];
}

export interface ConnectedNotificationEvent {
  user_id: string;
}

export interface AccessRequestCreatedEvent {
  request_id: string;
  doc_id: string;
  doc_title: string;
  requester_id: string;
  requester_name: string;
  reason: string | null;
  created_at: string;
}

export interface AccessRequestDecidedEvent {
  request_id: string;
  doc_id: string;
  doc_title: string;
  status: "APPROVED" | "DENIED";
  expires_at: string | null;
  decided_at: string;
}

export interface DocumentStatusChangedEvent {
  doc_id: string;
  status: DocumentStatus;
  page_count?: number | null;
  chunk_count?: number;
  error_message?: string | null;
}

export interface HeartbeatEvent {
  ts: string;
}

export type FeedScope = "cross_team" | "team_only";

export interface CreateFeedPostRequest {
  team_id: string;
  title: string;
  summary: string;
  tags?: string[];
  scope?: FeedScope;
  source_doc_id?: string | null;
}

export interface FeedPostOut {
  id: string;
  team_id: string;
  team_name: string;
  author_id: string;
  author_name: string;
  source_doc_id: string | null;
  source_doc_title: string | null;
  source_doc_visibility: DocumentVisibility | null;
  title: string;
  summary: string;
  tags: string[];
  scope: FeedScope;
  like_count: number;
  comment_count: number;
  adoption_count: number;
  liked_by_me: boolean;
  adopted_by_active_team: boolean;
  created_at: string;
}

export interface FeedPostListResponse {
  posts: FeedPostOut[];
  total: number;
}

export interface AdoptFeedPostRequest {
  target_team_id: string;
  visibility?: DocumentVisibility;
}

export interface AdoptFeedPostResponse {
  post_id: string;
  adoption_count: number;
  document: DocumentOut;
  deduplicated: boolean;
}

export interface FeedLikeResponse {
  post_id: string;
  liked: boolean;
  like_count: number;
}

export interface CreateFeedCommentRequest {
  body: string;
  parent_comment_id?: string | null;
}

export interface FeedCommentOut {
  id: string;
  post_id: string;
  author_id: string;
  author_name: string;
  parent_comment_id: string | null;
  body: string;
  created_at: string;
}

export interface FeedCommentListResponse {
  comments: FeedCommentOut[];
}

export interface FeedPostCreatedEvent {
  post_id: string;
  team_id: string;
  team_name: string;
  author_name: string;
  title: string;
  scope: FeedScope;
}

export interface FeedCommentCreatedEvent {
  post_id: string;
  comment_id: string;
  author_name: string;
  body: string;
}

export interface FeedPostAdoptedEvent {
  post_id: string;
  adopted_doc_id: string;
  target_team_id: string;
  adopter_name: string;
}

export interface CreateConversationRequest {
  team_id: string;
  title?: string;
}

export interface RenameConversationRequest {
  title: string;
}

export interface ConversationOut {
  id: string;
  team_id: string;
  user_id: string;
  title: string;
  created_at: string;
  updated_at: string;
}

export interface ConversationListResponse {
  conversations: ConversationOut[];
}

export interface AppendConversationMessageRequest {
  role: "user" | "assistant";
  content: string;
  citations?: CitationItem[];
  locked_documents?: LockedDocumentItem[];
  crag_meta?: QACragMetaEvent | null;
}

export interface ConversationMessageOut {
  id: string;
  conversation_id: string;
  role: "user" | "assistant";
  content: string;
  citations: CitationItem[];
  locked_documents: LockedDocumentItem[];
  crag_meta: QACragMetaEvent | null;
  created_at: string;
}

export interface ConversationDetailResponse {
  conversation: ConversationOut;
  messages: ConversationMessageOut[];
}
