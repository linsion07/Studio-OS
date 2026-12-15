BEGIN;
CREATE TABLE proposals (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    author TEXT NOT NULL,
    teacher TEXT NOT NULL,
    partner TEXT NOT NULL,
    status TEXT NOT NULL,
    submitted INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    budget_cents INTEGER NOT NULL,
    document TEXT NOT NULL CHECK (json_valid(document))
);
CREATE INDEX proposal_order ON proposals(updated_at DESC, id);
CREATE INDEX proposal_review_queue ON proposals(submitted, status, updated_at DESC);

CREATE TABLE proposal_events (
    proposal_id TEXT NOT NULL,
    version INTEGER NOT NULL,
    kind TEXT NOT NULL,
    document TEXT NOT NULL CHECK (json_valid(document)),
    PRIMARY KEY (proposal_id, version),
    FOREIGN KEY (proposal_id) REFERENCES proposals(id)
);
CREATE TABLE proposal_revisions (
    proposal_id TEXT NOT NULL,
    revision INTEGER NOT NULL,
    document TEXT NOT NULL CHECK (json_valid(document)),
    PRIMARY KEY (proposal_id, revision),
    FOREIGN KEY (proposal_id) REFERENCES proposals(id)
);
CREATE TABLE proposal_submissions (
    proposal_id TEXT NOT NULL,
    revision INTEGER NOT NULL,
    document TEXT NOT NULL CHECK (json_valid(document)),
    PRIMARY KEY (proposal_id, revision),
    FOREIGN KEY (proposal_id) REFERENCES proposals(id)
);
PRAGMA user_version=2;
COMMIT;
