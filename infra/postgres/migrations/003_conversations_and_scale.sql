-- =============================================================================
-- TeamVault Phase 8: Persistent ChatGPT-Style Conversations & 200+ Concurrency
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Persistent Conversations (Left-Sidebar Chat History)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS conversations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    team_id UUID NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    title TEXT NOT NULL DEFAULT 'New Chat',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_conversations_title_nonempty CHECK (length(trim(title)) > 0)
);

DROP TRIGGER IF EXISTS trg_conversations_updated_at ON conversations;
CREATE TRIGGER trg_conversations_updated_at
    BEFORE UPDATE ON conversations
    FOR EACH ROW
    EXECUTE FUNCTION set_updated_at();

CREATE INDEX IF NOT EXISTS idx_conversations_user_team_updated
    ON conversations (user_id, team_id, updated_at DESC);

-- -----------------------------------------------------------------------------
-- 2. Conversation Messages (Multi-Turn History, Citations & Locked Metadata)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS conversation_messages (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    conversation_id UUID NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
    role TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
    content TEXT NOT NULL,
    citations_json JSONB NOT NULL DEFAULT '[]'::jsonb,
    locked_docs_json JSONB NOT NULL DEFAULT '[]'::jsonb,
    crag_meta_json JSONB,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_conversation_messages_conv_created
    ON conversation_messages (conversation_id, created_at ASC);

-- -----------------------------------------------------------------------------
-- 3. Additional Concurrency Indexes for 200+ Simultaneous Users
-- -----------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_documents_team_ready
    ON documents (team_id, id)
    WHERE status = 'READY';
