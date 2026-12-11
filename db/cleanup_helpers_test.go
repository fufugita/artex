package db

import (
	"errors"
	"fmt"
	"testing"
)

// These helpers report a failed test cleanup instead of swallowing it: a silent
// failure leaves the test's rows behind for the next run on the same database.

// cleanupErr reports err from the cleanup step described by what.
func cleanupErr(t *testing.T, what string, err error) {
	t.Helper()
	if err != nil {
		t.Errorf("cleanup %s: %v", what, err)
	}
}

// cleanupExec runs one cleanup statement. Matching no row is not an error.
func cleanupExec(t *testing.T, d *DB, query string, args ...any) {
	t.Helper()
	_, err := d.Exec(query, args...)
	cleanupErr(t, query, err)
}

// cleanupProfile deletes a profile through DeleteProfile. A profile the test
// already deleted is not an error.
func cleanupProfile(t *testing.T, d *DB, id int64) {
	t.Helper()
	if err := d.DeleteProfile(id); !errors.Is(err, ErrLLMProfileNotFound) {
		cleanupErr(t, fmt.Sprintf("profile %d", id), err)
	}
}

// mkTestTask creates a task row (and the exploration it requires) for a
// fixture. intercept_pending.task_id is BIGINT with a cascading FK to tasks
// since migration 0007, so a synthetic string id no longer stands in for a
// task. Returns the task id; everything it created is removed at cleanup.
func mkTestTask(t *testing.T, d *DB, name string) int64 {
	t.Helper()
	var expID int64
	if err := d.QueryRow(`INSERT INTO explorations(description, goal) VALUES ($1,$1) RETURNING id`, name).Scan(&expID); err != nil {
		t.Fatalf("create exploration: %v", err)
	}
	var id int64
	if err := d.QueryRow(`INSERT INTO tasks(name, description, goal, exploration_id) VALUES ($1,$1,$1,$2) RETURNING id`,
		name, expID).Scan(&id); err != nil {
		t.Fatalf("create task: %v", err)
	}
	// Cleanups run LIFO, and a test usually registers d.Close() BEFORE it
	// creates its fixture — so the connection here is often already closed by
	// the time this runs. Open a short-lived connection instead of reusing d.
	dsn := testDSN(t)
	t.Cleanup(func() {
		cd, err := Open(dsn)
		if err != nil {
			t.Logf("fixture cleanup: open: %v", err)
			return
		}
		defer cd.Close()
		cleanupExec(t, cd, `DELETE FROM tasks WHERE id=$1`, id)
		cleanupExec(t, cd, `DELETE FROM explorations WHERE id=$1`, expID)
	})
	return id
}
