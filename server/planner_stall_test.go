package server

import (
	"context"
	"sync/atomic"
	"testing"
	"time"
)

// The planner supervisor exists because plannerLoop can block inside a round
// without returning: a tool call or approval wait that ignores cancellation
// leaves a live goroutine that never plans again, while the task still reports
// "running". Nothing surfaces — no error, no terminal status, no heartbeat.
// These tests pin the two properties that matter: a stalled loop is replaced,
// and a healthy loop is left alone.

// stallBeat stamps a planner beat `age` in the past, as plannerLoop does at the
// top of every round.
func stallBeat(e *Engine, taskID string, age time.Duration) {
	e.plannerBeat.Store(taskID, time.Now().Add(-age).Unix())
}

func TestPlannerSupervisorReplacesAStalledLoop(t *testing.T) {
	e := &Engine{stallGraceOverride: 3 * time.Second}
	const taskID = "stall-1"

	// A plannerLoop that hangs forever, like a round blocked in a tool call
	// that never checks ctx. It still honours the shutdown signal of the
	// test, so the test itself cannot hang.
	started := make(chan struct{}, 8)
	release := make(chan struct{})
	var launches atomic.Int32
	stuckLoop := func(ctx context.Context, _ *Task) {
		launches.Add(1)
		select {
		case started <- struct{}{}:
		default:
		}
		select {
		case <-release:
		case <-ctx.Done():
		}
		// After a supervisor-driven cancel the loop must return, so the
		// replacement gets a clean slot.
	}

	supRoutine := make(chan struct{})
	ctx, stop := context.WithCancel(context.Background())
	defer func() { stop(); close(release); <-supRoutine }()

	go func() {
		defer close(supRoutine)
		e.plannerSupervisorWith(ctx, nil, taskID, stuckLoop)
	}()

	// First incarnation starts.
	select {
	case <-started:
	case <-time.After(2 * time.Second):
		t.Fatal("the first planner loop never started")
	}

	// Age its beat past the grace period; the supervisor checks every
	// plannerStallGrace/2.
	stallBeat(e, taskID, e.stallGrace()+2*time.Second)

	select {
	case <-started:
		// A second incarnation began: the stalled one was replaced.
	case <-time.After(20 * e.stallGrace()):
		t.Fatal("a stalled planner loop was not restarted")
	}
	if got := launches.Load(); got < 2 {
		t.Fatalf("planner loop launched %d times, want at least 2", got)
	}
}

func TestPlannerSupervisorLeavesAHealthyLoopAlone(t *testing.T) {
	e := &Engine{stallGraceOverride: 3 * time.Second}
	const taskID = "stall-2"

	var launches atomic.Int32
	running := make(chan struct{})
	healthyLoop := func(ctx context.Context, _ *Task) {
		launches.Add(1)
		close(running)
		<-ctx.Done() // a healthy loop only ends when its context ends
	}

	ctx, stop := context.WithCancel(context.Background())
	defer stop()
	go e.plannerSupervisorWith(ctx, nil, taskID, healthyLoop)

	select {
	case <-running:
	case <-time.After(2 * time.Second):
		t.Fatal("planner loop never started")
	}

	// A loop between rounds keeps stamping its beat; that is what "healthy"
	// means here. Feed fresh beats for a few check intervals and assert the
	// supervisor never replaces the loop.
	deadline := time.Now().Add(2*e.stallGrace() + time.Second)
	for time.Now().Before(deadline) {
		stallBeat(e, taskID, 0) // the round just started
		time.Sleep(e.stallGrace() / 3)
	}
	if got := launches.Load(); got != 1 {
		t.Fatalf("healthy planner loop restarted %d times, want exactly 1 launch", got)
	}
}

// TestPlannerSupervisorAbandonsALoopThatIgnoresCancellation pins the property
// that makes the watchdog useful: a round which never honours ctx is the exact
// failure it exists for, so the supervisor must not wait on it forever. Before
// this bound existed, cancel() followed by `<-done` moved the hang from the
// planner loop into the supervisor and the task stayed silent anyway.
func TestPlannerSupervisorAbandonsALoopThatIgnoresCancellation(t *testing.T) {
	e := &Engine{stallGraceOverride: 3 * time.Second}
	const taskID = "stall-ignores-ctx"

	release := make(chan struct{}) // never closed until the test ends
	defer close(release)

	var launches atomic.Int32
	started := make(chan struct{}, 8)
	// Ignores ctx entirely: this is a tool call or approval wait that never
	// returns, the case the watchdog is for.
	stuck := func(_ context.Context, _ *Task) {
		launches.Add(1)
		select {
		case started <- struct{}{}:
		default:
		}
		<-release
	}

	ctx, stop := context.WithCancel(context.Background())
	// Do NOT block on the supervisor at teardown: every incarnation ignores ctx,
	// so a bounded supervisor still cycles (abandon, restart, abandon, ...) until
	// stop() ends it. Waiting on it here would test the supervisor's shutdown,
	// not the property this test is about.
	defer stop()

	go e.plannerSupervisorWith(ctx, nil, taskID, stuck)

	select {
	case <-started:
	case <-time.After(2 * time.Second):
		t.Fatal("the first planner loop never started")
	}
	stallBeat(e, taskID, e.stallGrace()+2*time.Second)

	// The replacement must start even though the first incarnation never
	// returned. The drain bound is 30s in production; this test's grace is 3s,
	// so allow a generous window rather than teaching the code about tests.
	select {
	case <-started:
		// A second incarnation began: the wedged one was abandoned.
	case <-time.After(plannerStallDrainGrace + 20*time.Second):
		t.Fatal("the supervisor waited forever on a loop that ignores cancellation")
	}
	if got := launches.Load(); got < 2 {
		t.Fatalf("planner loop launched %d times, want at least 2", got)
	}
}
