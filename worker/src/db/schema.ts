/** The database schema, as text so the Worker can apply it with its own credentials. */
export const SCHEMA = String.raw`
-- Keel's memory (SurrealDB 4). Safe to run again: every DEFINE uses OVERWRITE.
-- created_at accepts the phone's own time, because things are often created offline.

DEFINE TABLE OVERWRITE entry SCHEMAFULL;
DEFINE FIELD OVERWRITE owner          ON entry TYPE string;
DEFINE FIELD OVERWRITE kind           ON entry TYPE string ASSERT string::len($value) > 0;
DEFINE FIELD OVERWRITE title          ON entry TYPE string ASSERT string::len($value) > 0;
DEFINE FIELD OVERWRITE body           ON entry TYPE string DEFAULT "";
DEFINE FIELD OVERWRITE attrs          ON entry TYPE object FLEXIBLE DEFAULT {};
DEFINE FIELD OVERWRITE status         ON entry TYPE option<"open" | "done" | "dropped" | "waiting">;
DEFINE FIELD OVERWRITE priority       ON entry TYPE option<"urgent" | "high" | "normal" | "low">;
DEFINE FIELD OVERWRITE due_at         ON entry TYPE option<datetime>;
DEFINE FIELD OVERWRITE remind_at      ON entry TYPE option<datetime>;
DEFINE FIELD OVERWRITE scheduled_for  ON entry TYPE option<string> ASSERT $value = NONE OR $value = /^\d{4}-\d{2}-\d{2}$/;
DEFINE FIELD OVERWRITE source_message ON entry TYPE option<string>;
DEFINE FIELD OVERWRITE embedding      ON entry TYPE option<array<float>>;
DEFINE FIELD OVERWRITE created_at     ON entry TYPE datetime VALUE $before OR $value OR time::now() READONLY;
DEFINE FIELD OVERWRITE updated_at     ON entry TYPE datetime VALUE time::now();
DEFINE FIELD OVERWRITE deleted_at     ON entry TYPE option<datetime>;

DEFINE INDEX OVERWRITE entry_owner_updated ON entry FIELDS owner, updated_at;
DEFINE INDEX OVERWRITE entry_owner_kind    ON entry FIELDS owner, kind;
DEFINE INDEX OVERWRITE entry_embedding     ON entry FIELDS embedding HNSW DIMENSION 768 DIST COSINE;
DEFINE ANALYZER OVERWRITE entry_text TOKENIZERS blank, class FILTERS lowercase, ascii, snowball(english);
DEFINE INDEX OVERWRITE entry_title_ft ON entry FIELDS title FULLTEXT ANALYZER entry_text BM25;
DEFINE INDEX OVERWRITE entry_body_ft  ON entry FIELDS body  FULLTEXT ANALYZER entry_text BM25;

DEFINE TABLE OVERWRITE link TYPE RELATION FROM entry TO entry SCHEMAFULL;
DEFINE FIELD OVERWRITE owner      ON link TYPE string;
DEFINE FIELD OVERWRITE relation   ON link TYPE string ASSERT string::len($value) > 0;
DEFINE FIELD OVERWRITE created_at ON link TYPE datetime VALUE $before OR $value OR time::now() READONLY;
DEFINE FIELD OVERWRITE updated_at ON link TYPE datetime VALUE time::now();
DEFINE FIELD OVERWRITE deleted_at ON link TYPE option<datetime>;
DEFINE INDEX OVERWRITE link_owner_updated ON link FIELDS owner, updated_at;

DEFINE TABLE OVERWRITE revision SCHEMAFULL;
DEFINE FIELD OVERWRITE owner         ON revision TYPE string;
DEFINE FIELD OVERWRITE entry         ON revision TYPE record<entry>;
DEFINE FIELD OVERWRITE before        ON revision TYPE option<object> FLEXIBLE;
DEFINE FIELD OVERWRITE after         ON revision TYPE option<object> FLEXIBLE;
DEFINE FIELD OVERWRITE cause_message ON revision TYPE option<string>;
DEFINE FIELD OVERWRITE at            ON revision TYPE datetime VALUE time::now() READONLY;
DEFINE INDEX OVERWRITE revision_entry ON revision FIELDS owner, entry;

DEFINE TABLE OVERWRITE kind SCHEMAFULL;
DEFINE FIELD OVERWRITE owner           ON kind TYPE string;
DEFINE FIELD OVERWRITE name            ON kind TYPE string;
DEFINE FIELD OVERWRITE description     ON kind TYPE string;
DEFINE FIELD OVERWRITE suggested_attrs ON kind TYPE array<string> DEFAULT [];
DEFINE FIELD OVERWRITE default_view    ON kind TYPE option<string>;
DEFINE INDEX OVERWRITE kind_owner_name ON kind FIELDS owner, name UNIQUE;

DEFINE FIELD OVERWRITE cause_message ON link TYPE option<string>;
DEFINE FIELD OVERWRITE cause_message ON kind TYPE option<string>;

DEFINE TABLE OVERWRITE message SCHEMAFULL;
DEFINE FIELD OVERWRITE owner      ON message TYPE string;
DEFINE FIELD OVERWRITE role       ON message TYPE "user" | "assistant";
DEFINE FIELD OVERWRITE content    ON message TYPE string;
DEFINE FIELD OVERWRITE receipt    ON message TYPE option<object> FLEXIBLE;
DEFINE FIELD OVERWRITE processed  ON message TYPE bool DEFAULT true;
DEFINE FIELD OVERWRITE partial    ON message TYPE option<bool>;
DEFINE FIELD OVERWRITE model      ON message TYPE option<string>;
DEFINE FIELD OVERWRITE thread     ON message TYPE option<string>;
DEFINE FIELD OVERWRITE deleted_at ON message TYPE option<datetime>;
DEFINE FIELD OVERWRITE created_at ON message TYPE datetime VALUE $before OR $value OR time::now() READONLY;
-- Optional, because SurrealDB won't add a required field to a table that already has rows. The UPDATE below fills it in.
DEFINE FIELD OVERWRITE updated_at ON message TYPE option<datetime> VALUE time::now();
DEFINE INDEX OVERWRITE message_owner_created ON message FIELDS owner, created_at;
DEFINE INDEX OVERWRITE message_owner_updated ON message FIELDS owner, updated_at;
-- Messages from before updated_at existed get one, so they sync.
UPDATE message SET processed = processed WHERE updated_at = NONE;

DEFINE TABLE OVERWRITE settings SCHEMAFULL;
DEFINE FIELD OVERWRITE owner       ON settings TYPE string;
DEFINE FIELD OVERWRITE tz          ON settings TYPE string DEFAULT "UTC";
DEFINE FIELD OVERWRITE brief_time  ON settings TYPE option<string>;
DEFINE FIELD OVERWRITE review_time ON settings TYPE option<string>;

-- The first app didn't write down when something was done, only when it last changed. Any later change would lose that.
UPDATE entry SET attrs.done_at = <string>time::floor(updated_at, 1s) WHERE status = "done" AND attrs.done_at = NONE RETURN NONE;
`;
