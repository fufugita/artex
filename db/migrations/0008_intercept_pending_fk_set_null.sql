-- Correction to 0007: the intercept_pending -> tasks foreign key must be
-- ON DELETE SET NULL, not ON DELETE CASCADE.
--
-- 0007 introduced the constraint with CASCADE, which contradicts what the
-- delete path already does. Deleting a task first settles its open target
-- requests to "denied by the system" (db.settleTaskTargetRequests) precisely so
-- the approval history survives the task that asked for it — that is the
-- operator's audit trail for what the engine was and was not allowed to touch.
-- A cascading delete then removes those very rows, so the settle step is
-- visible only for the instant between the UPDATE and the DELETE.
--
-- SET NULL keeps the decision record and drops only the pointer to a task that
-- no longer exists, which is what the archive/audit views expect: a gate row
-- with no task is history, not an orphan.
--
-- 0007 is left untouched: published migrations are checksummed, and editing one
-- after it has been applied is refused. This migration carries the fix.

BEGIN;

DO $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM pg_constraint
         WHERE conname = 'intercept_pending_task_id_fkey'
           AND confdeltype <> 'n'
    ) THEN
        ALTER TABLE intercept_pending DROP CONSTRAINT intercept_pending_task_id_fkey;
    END IF;

    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'intercept_pending_task_id_fkey') THEN
        ALTER TABLE intercept_pending
          ADD CONSTRAINT intercept_pending_task_id_fkey
          FOREIGN KEY (task_id) REFERENCES tasks(id) ON DELETE SET NULL;
    END IF;
END $$;

COMMIT;