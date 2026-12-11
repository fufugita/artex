-- intercept_pending.task_id was TEXT: a type no other task reference uses.
--
-- Three consequences, all visible in production:
--   1. Every join/compare against tasks.id (BIGINT) depends on an implicit
--      cast, so `where task_id = 19` fails outright with
--      "operator does not exist: text = integer" and callers must quote the
--      number. Queries that do cast cannot use an index on either side.
--   2. With no foreign key, deleting a task leaves its gate rows behind
--      forever; the gates panel then shows approvals for a task that is gone.
--   3. With no index on task_id, the per-task gate lookup the console and the
--      planner both run is a sequential scan of every gate ever recorded.
--
-- The column becomes BIGINT with an ON DELETE CASCADE foreign key, matching
-- every other task-scoped table (task_scope, findings, task_assets, ...).
-- A row whose task_id is not a number, or names a task that no longer exists,
-- cannot be repaired meaningfully and is deleted: it is a gate decision for
-- something that cannot already be acted on.
-- (0008 corrects the delete action to SET NULL: see that file for why.)

BEGIN;

-- The migration must be idempotent: a database created from the CURRENT
-- schema.sql already has task_id as BIGINT with the FK, and the test
-- framework applies every migration on top of a fresh schema. Comparing
-- against the column's actual type keeps both paths working, and the regex
-- check (which only exists for text) runs only when the column is still TEXT.
DO $$
DECLARE col_type TEXT;
BEGIN
    SELECT data_type INTO col_type
      FROM information_schema.columns
     WHERE table_name = 'intercept_pending' AND column_name = 'task_id';

    IF col_type = 'text' THEN
        -- Rows that cannot be cast, or that name a task which no longer
        -- exists, are gate decisions for something already gone: drop them so
        -- the ALTER and the foreign key below cannot fail on legacy data.
        EXECUTE 'DELETE FROM intercept_pending p
                  WHERE p.task_id IS NULL
                     OR p.task_id !~ ''^[0-9]+$''
                     OR NOT EXISTS (SELECT 1 FROM tasks t WHERE t.id = p.task_id::bigint)';
    ELSIF col_type = 'bigint' THEN
        -- Already converted (fresh schema, or a previous run): only orphan
        -- rows need removing before the FK is (re)asserted.
        EXECUTE 'DELETE FROM intercept_pending p
                  WHERE p.task_id IS NOT NULL
                    AND NOT EXISTS (SELECT 1 FROM tasks t WHERE t.id = p.task_id)';
    END IF;
END $$;

-- uq_intercept_pending_target is ON (COALESCE(task_id,''), ...). The empty
-- string only made sense while the column was TEXT; against a BIGINT it is a
-- type error, and it would abort the ALTER below. Postgres uses the first of
-- the two arguments as the index expression, so the index has to be rebuilt
-- after the type change: drop it here, recreate it as COALESCE(task_id,0).
DROP INDEX IF EXISTS uq_intercept_pending_target;

-- ALTER COLUMN TYPE is a no-op when the column is already BIGINT, but it
-- still takes an ACCESS EXCLUSIVE lock, so guard it on the current type.
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM information_schema.columns
                WHERE table_name = 'intercept_pending' AND column_name = 'task_id'
                  AND data_type = 'text') THEN
        ALTER TABLE intercept_pending ALTER COLUMN task_id TYPE BIGINT USING task_id::bigint;
    END IF;
END $$;

-- ADD CONSTRAINT has no IF NOT EXISTS; on a fresh schema the FK (declared in
-- schema.sql) is already there.
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'intercept_pending_task_id_fkey') THEN
        ALTER TABLE intercept_pending
          ADD CONSTRAINT intercept_pending_task_id_fkey
          FOREIGN KEY (task_id) REFERENCES tasks(id) ON DELETE CASCADE;
    END IF;
END $$;

-- Recreated with a numeric COALESCE and the original partial predicate. The
-- predicate matters: the constraint is "one OPEN request per target", not "one
-- row per target". Decided rows are history and legitimately repeat (a target
-- approved, re-gated and approved again), so a non-partial index would reject
-- the existing table.
CREATE UNIQUE INDEX IF NOT EXISTS uq_intercept_pending_target
    ON intercept_pending (COALESCE(task_id,0), COALESCE(conversation_id,0), target_key)
    WHERE status = 'pending' AND target_key IS NOT NULL;

-- The gates panel filters by task and status, newest first; the planner asks
-- the same question when it checks for a pending approval.
CREATE INDEX IF NOT EXISTS idx_intercept_pending_task
  ON intercept_pending (task_id, status, created_at DESC);

COMMIT;