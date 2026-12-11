-- =============================================================================
-- TeamVault Phase 7 Innovation Feed & Cross-Team Vector Adoption (PostgreSQL 16)
-- =============================================================================

ALTER TABLE documents
    ADD COLUMN IF NOT EXISTS forked_from_doc_id UUID REFERENCES documents(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS forked_from_team_id UUID REFERENCES teams(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS adoption_count INTEGER NOT NULL DEFAULT 0 CHECK (adoption_count >= 0);

CREATE INDEX IF NOT EXISTS idx_documents_forked_from_doc_id
    ON documents (forked_from_doc_id)
    WHERE forked_from_doc_id IS NOT NULL;

-- -----------------------------------------------------------------------------
-- 1. Innovation Feed Posts
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS feed_posts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    team_id UUID NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
    author_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    source_doc_id UUID REFERENCES documents(id) ON DELETE SET NULL,
    title TEXT NOT NULL,
    summary TEXT NOT NULL,
    tags TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    scope TEXT NOT NULL DEFAULT 'cross_team' CHECK (scope IN ('cross_team', 'team_only')),
    like_count INTEGER NOT NULL DEFAULT 0 CHECK (like_count >= 0),
    comment_count INTEGER NOT NULL DEFAULT 0 CHECK (comment_count >= 0),
    adoption_count INTEGER NOT NULL DEFAULT 0 CHECK (adoption_count >= 0),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_feed_posts_title_nonempty CHECK (length(trim(title)) > 0),
    CONSTRAINT chk_feed_posts_summary_nonempty CHECK (length(trim(summary)) > 0)
);

DROP TRIGGER IF EXISTS trg_feed_posts_updated_at ON feed_posts;
CREATE TRIGGER trg_feed_posts_updated_at
    BEFORE UPDATE ON feed_posts
    FOR EACH ROW
    EXECUTE FUNCTION set_updated_at();

CREATE INDEX IF NOT EXISTS idx_feed_posts_scope_created
    ON feed_posts (scope, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_feed_posts_team_created
    ON feed_posts (team_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_feed_posts_tags_gin
    ON feed_posts USING GIN (tags);

-- -----------------------------------------------------------------------------
-- 2. Idempotent Likes (composite PK prevents duplicate likes under concurrency)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS feed_likes (
    post_id UUID NOT NULL REFERENCES feed_posts(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (post_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_feed_likes_user_id
    ON feed_likes (user_id, post_id);

-- -----------------------------------------------------------------------------
-- 3. Threaded Comments
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS feed_comments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    post_id UUID NOT NULL REFERENCES feed_posts(id) ON DELETE CASCADE,
    author_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    parent_comment_id UUID REFERENCES feed_comments(id) ON DELETE CASCADE,
    body TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_feed_comments_body_nonempty CHECK (length(trim(body)) > 0)
);

CREATE INDEX IF NOT EXISTS idx_feed_comments_post_created
    ON feed_comments (post_id, created_at ASC);
