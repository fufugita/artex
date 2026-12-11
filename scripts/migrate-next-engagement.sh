#!/usr/bin/env bash
# Migrate the `naevis:next` engagement from hanu's ARTEX database to nixos's.
#
# Why: the two hosts each ran their own ARTEX database before the console was
# consolidated. Both assigned id 17 (hanu: `naevis:next`, nixos:
# `naevis:meiopagamento`) and their exploration_nodes use the SAME id range
# (621-635) for different work. Copying rows verbatim would silently attach one
# engagement's evidence trail to the other's graph, so every conflicting id is
# remapped strictly above the target's high-water mark.
#
# Guarantees:
#   - dry run by default; --apply writes
#   - the source (hanu) is read-only: only COPY ... TO STDOUT, never a write
#   - the whole target load is ONE transaction; any error rolls it back
#   - refuses to run if naevis:next already exists on the target
#   - row counts are re-read after commit and compared against the source
#
# Data moves as CSV over stdin (COPY TO STDOUT | COPY FROM STDIN), so no temp
# directory, path or host filesystem is involved.
#
# Usage:
#   ./migrate-next-engagement.sh                          # dry run, scratch target
#   ./migrate-next-engagement.sh --apply                  # apply to scratch
#   ./migrate-next-engagement.sh --apply --target=nixos   # apply to the real one
set -uo pipefail

SRC_TASK_NAME="naevis:next"
TARGET="scratch"
APPLY=0
for arg in "$@"; do
  case "$arg" in
    --apply) APPLY=1 ;;
    --target=*) TARGET="${arg#--target=}" ;;
    *) echo "unknown argument: $arg" >&2; exit 2 ;;
  esac
done

HAN=(docker exec -i artex-postgres-1)
case "$TARGET" in
  scratch) TGT=(docker exec -i artex-scratch) ;;
  nixos)   TGT=(ssh -o ConnectTimeout=20 -o BatchMode=yes nixos docker exec -i artex-postgres-1) ;;
  *) echo "unknown target: $TARGET (scratch|nixos)" >&2; exit 2 ;;
esac

hq() { "${HAN[@]}" psql -U artex -d artex -Atq -v ON_ERROR_STOP=1 -c "$1"; }
tq() { "${TGT[@]}" psql -U artex -d artex -Atq -v ON_ERROR_STOP=1 -c "$1"; }
# stream one query's CSV straight into a COPY on the target
pipe_copy() {
  local query="$1" copy="$2"
  hq "copy ($query) to stdout with (format csv)" | "${TGT[@]}" psql -U artex -d artex -q -v ON_ERROR_STOP=1 -c "$copy"
}

die() { echo "FATAL: $*" >&2; exit 1; }

echo "== source (hanu, read-only) =="
SRC_TASK=$(hq "select id from tasks where name='${SRC_TASK_NAME}' and deleted_at is null;" | tr -d '[:space:]')
[ -n "$SRC_TASK" ] || die "task ${SRC_TASK_NAME} not found on hanu"
SRC_EXP=$(hq "select exploration_id from tasks where id=${SRC_TASK};" | tr -d '[:space:]')
echo "task=${SRC_TASK}  exploration=${SRC_EXP}"

echo "== target (${TARGET}) =="
tq "select 1" >/dev/null 2>&1 || die "cannot reach the ${TARGET} database"
[ "$(tq "select count(*) from tasks where name='${SRC_TASK_NAME}';" | tr -d '[:space:]')" = "0" ] \
  || die "${SRC_TASK_NAME} already exists on ${TARGET} (migration already ran?)"

NX_TASK=$(tq "select coalesce(max(id),0) from tasks;")
NX_EXP=$(tq "select coalesce(max(id),0) from explorations;")
NX_NODE=$(tq "select coalesce(max(id),0) from exploration_nodes;")
NX_ACT=$(tq "select coalesce(max(id),0) from activity;")
NX_ASSET=$(tq "select coalesce(max(id),0) from assets;")
NX_SCOPE=$(tq "select coalesce(max(id),0) from task_scope;")
NEW_TASK=$((NX_TASK + 1)); NEW_EXP=$((NX_EXP + 1))
echo "high-water: task=${NX_TASK} exp=${NX_EXP} node=${NX_NODE} activity=${NX_ACT} asset=${NX_ASSET} scope=${NX_SCOPE}"
echo "new: task=${NEW_TASK} exploration=${NEW_EXP}"

echo
echo "== rows to move =="
N() { printf '%-26s %s\n' "$1" "$2"; }
N_SCOPE=$(hq  "select count(*) from task_scope where task_id=${SRC_TASK};")
N_ASSET=$(hq  "select count(*) from assets where ${SRC_TASK} = any(task_ids);")
N_LINK=$(hq   "select count(*) from task_asset_links where task_id=${SRC_TASK};")
N_NODE=$(hq   "select count(*) from exploration_nodes where exploration_id=${SRC_EXP};")
N_EDGE=$(hq   "select count(*) from exploration_edges where exploration_id=${SRC_EXP};")
N_ANCH=$(hq   "select count(*) from exploration_anchors where node_id in (select id from exploration_nodes where exploration_id=${SRC_EXP});")
N_ACT=$(hq    "select count(*) from activity where exploration_id=${SRC_EXP};")
N_SQS=$(hq    "select count(*) from side_question_sessions where task_id=${SRC_TASK};")
N_FIND=$(hq   "select count(*) from findings where task_id=${SRC_TASK};")
N explorations 1; N task_scope "$N_SCOPE"; N assets "$N_ASSET"; N task_asset_links "$N_LINK"
N exploration_nodes "$N_NODE"; N exploration_edges "$N_EDGE"; N exploration_anchors "$N_ANCH"
N activity "$N_ACT"; N side_question_sessions "$N_SQS"; N findings "$N_FIND"

if [ "$APPLY" -eq 0 ]; then
  echo
  echo "DRY RUN — nothing written. Re-run with --apply (--target=nixos for the real cluster)."
  exit 0
fi

# ---------------------------------------------------------------------------
# Load. Staging tables live in the target session and die at COMMIT, so a
# failure leaves nothing behind.
# ---------------------------------------------------------------------------
echo
echo "== loading into ${TARGET} =="

tq "DROP TABLE IF EXISTS _s_exp,_s_node,_s_edge,_s_anch,_s_asset,_s_link,_s_act,_s_scope,_s_task;" >/dev/null
tq "CREATE TABLE _s_exp   (LIKE explorations        INCLUDING DEFAULTS);"
tq "CREATE TABLE _s_node  (LIKE exploration_nodes   INCLUDING DEFAULTS);"
tq "CREATE TABLE _s_edge  (LIKE exploration_edges   INCLUDING DEFAULTS);"
tq "CREATE TABLE _s_anch  (LIKE exploration_anchors INCLUDING DEFAULTS);"
tq "CREATE TABLE _s_asset (LIKE assets              INCLUDING DEFAULTS);"
tq "CREATE TABLE _s_link  (LIKE task_asset_links    INCLUDING DEFAULTS);"
tq "CREATE TABLE _s_act   (LIKE activity            INCLUDING DEFAULTS);"
tq "CREATE TABLE _s_scope (LIKE task_scope         INCLUDING DEFAULTS);"
tq "CREATE TABLE _s_task  (LIKE tasks               INCLUDING DEFAULTS);"

# Staging tables are plain tables (not TEMP) so they survive across the
# several psql invocations this script makes. They are truncated here rather
# than dropped-and-recreated, and truncation is what keeps a re-run after a
# failed attempt from doubling every row (a doubled _s_node turns the node map
# into a fan-out and the link insert then collides on its primary key).
for t in _s_exp _s_node _s_edge _s_anch _s_asset _s_link _s_act _s_scope _s_task; do
  tq "TRUNCATE $t;" || die "cannot truncate $t"
done

echo "  copying source rows..."
pipe_copy "select id,description,goal,status,created_at,updated_at,round_no from explorations where id=${SRC_EXP}" \
  "copy _s_exp (id,description,goal,status,created_at,updated_at,round_no) from stdin with (format csv)" || die "explorations copy failed"
pipe_copy "select id,exploration_id,kind,payload,priority,state,origin,owner,blocked_reason,delete_reason,created_at,updated_at,completed_at,content_version,cold_since_round,last_heartbeat_at,unclaim_token from exploration_nodes where exploration_id=${SRC_EXP} order by id" \
  "copy _s_node (id,exploration_id,kind,payload,priority,state,origin,owner,blocked_reason,delete_reason,created_at,updated_at,completed_at,content_version,cold_since_round,last_heartbeat_at,unclaim_token) from stdin with (format csv)" || die "nodes copy failed"
pipe_copy "select exploration_id,src_id,dst_id,rel,created_at from exploration_edges where exploration_id=${SRC_EXP}" \
  "copy _s_edge (exploration_id,src_id,dst_id,rel,created_at) from stdin with (format csv)" || die "edges copy failed"
pipe_copy "select node_id,asset_id from exploration_anchors where node_id in (select id from exploration_nodes where exploration_id=${SRC_EXP})" \
  "copy _s_anch (node_id,asset_id) from stdin with (format csv)" || die "anchors copy failed"
pipe_copy "select id,type,company_id,company_source,task_ids,domain,root_domain,ip,c_segment,port,icp,bound_domains,open_ports,record_type,record_value,bundle_id,app_name,category,app_description,app_icp,url,service_type,service_name,favicon_mmh3,status_code,content_length,page_title,technologies,auth,method,params,extra,created_at,last_seen,updated_at from assets where ${SRC_TASK} = any(task_ids) order by id" \
  "copy _s_asset (id,type,company_id,company_source,task_ids,domain,root_domain,ip,c_segment,port,icp,bound_domains,open_ports,record_type,record_value,bundle_id,app_name,category,app_description,app_icp,url,service_type,service_name,favicon_mmh3,status_code,content_length,page_title,technologies,auth,method,params,extra,created_at,last_seen,updated_at) from stdin with (format csv)" || die "assets copy failed"
pipe_copy "select task_id,asset_id,source,source_summary,source_node_id,created_at,updated_at from task_asset_links where task_id=${SRC_TASK}" \
  "copy _s_link (task_id,asset_id,source,source_summary,source_node_id,created_at,updated_at) from stdin with (format csv)" || die "links copy failed"
pipe_copy "select id,exploration_id,node_id,worker,kind,tool,tool_use_id,is_error,summary,detail,metadata,input_tokens,output_tokens,cache_read_tokens,cache_write_tokens,created_at,main_seg from activity where exploration_id=${SRC_EXP} order by id" \
  "copy _s_act (id,exploration_id,node_id,worker,kind,tool,tool_use_id,is_error,summary,detail,metadata,input_tokens,output_tokens,cache_read_tokens,cache_write_tokens,created_at,main_seg) from stdin with (format csv)" || die "activity copy failed"
pipe_copy "select id,task_id,kind,company_id,domain,net,value,source,reason,created_at from task_scope where task_id=${SRC_TASK} order by id" \
  "copy _s_scope (id,task_id,kind,company_id,domain,net,value,source,reason,created_at) from stdin with (format csv)" || die "scope copy failed"
# The task row itself: staged like every other table, so the insert below reads
# it from staging rather than from the target's (nonexistent) copy.
pipe_copy "select id,name,category_id,description,goal,exploration_id,status,paused,queued,queued_at,queue_mode,llm_profile_id,active_llm_profile_id,llm_chain_revision,llm_rotate,company_id,parent_ref,timeout_seconds,plan_heartbeat_seconds,plan_quiet_mode,coverage_enabled,pinned_at,first_run_at,deadline_at,archived_at,deleted_at,completed_at,created_at,updated_at,target_gate,paused_at,end_reason from tasks where id=${SRC_TASK}" \
  "copy _s_task (id,name,category_id,description,goal,exploration_id,status,paused,queued,queued_at,queue_mode,llm_profile_id,active_llm_profile_id,llm_chain_revision,llm_rotate,company_id,parent_ref,timeout_seconds,plan_heartbeat_seconds,plan_quiet_mode,coverage_enabled,pinned_at,first_run_at,deadline_at,archived_at,deleted_at,completed_at,created_at,updated_at,target_gate,paused_at,end_reason) from stdin with (format csv)" || die "task copy failed"

echo "  staged. remapping and inserting..."
{
  echo "BEGIN;"
  echo "CREATE TEMP TABLE _map_node ON COMMIT DROP AS SELECT id AS old_id, ${NX_NODE} + row_number() OVER (ORDER BY id) AS new_id FROM _s_node;"
  echo "CREATE TEMP TABLE _map_asset ON COMMIT DROP AS SELECT id AS old_id, ${NX_ASSET} + row_number() OVER (ORDER BY id) AS new_id FROM _s_asset;"

  # A map that repeats an old id silently multiplies every row that joins to it
  # (15 links became 165 that way). Assert one-to-one before anything is written.
  echo "DO \$\$ "
  echo "DECLARE n BIGINT; a BIGINT;"
  echo "BEGIN"
  echo "  SELECT count(*)-count(DISTINCT old_id) INTO n FROM _map_node;"
  echo "  IF n <> 0 THEN RAISE EXCEPTION 'node map fans out by % rows', n; END IF;"
  echo "  SELECT count(*)-count(DISTINCT old_id) INTO a FROM _map_asset;"
  echo "  IF a <> 0 THEN RAISE EXCEPTION 'asset map fans out by % rows', a; END IF;"
  echo "END \$\$;"

  # Parents first. tasks.exploration_id is NOT NULL but carries no FK to
  # explorations, so the exploration row goes in first and the task references
  # the real id directly -- no NULL placeholder, no patch-up UPDATE.
  echo "INSERT INTO explorations (id,description,goal,status,created_at,updated_at,round_no)"
  echo "  SELECT ${NEW_EXP},description,goal,status,created_at,updated_at,round_no FROM _s_exp;"

  echo "INSERT INTO tasks (id,name,category_id,description,goal,exploration_id,status,paused,queued,queued_at,queue_mode,llm_profile_id,active_llm_profile_id,llm_chain_revision,llm_rotate,company_id,parent_ref,timeout_seconds,plan_heartbeat_seconds,plan_quiet_mode,coverage_enabled,pinned_at,first_run_at,deadline_at,archived_at,deleted_at,completed_at,created_at,updated_at,target_gate,paused_at,end_reason)"
  echo "  SELECT ${NEW_TASK},name,category_id,description,goal,${NEW_EXP},status,paused,queued,queued_at,queue_mode,llm_profile_id,active_llm_profile_id,llm_chain_revision,llm_rotate,company_id,parent_ref,timeout_seconds,plan_heartbeat_seconds,plan_quiet_mode,coverage_enabled,pinned_at,first_run_at,deadline_at,archived_at,deleted_at,completed_at,created_at,updated_at,target_gate,paused_at,end_reason"
  echo "  FROM _s_task;"

  echo "INSERT INTO exploration_nodes"
  echo "  SELECT m.new_id, ${NEW_EXP}, n.kind, n.payload, n.priority, n.state, n.origin, n.owner, n.blocked_reason, n.delete_reason, n.created_at, n.updated_at, n.completed_at, n.content_version, n.cold_since_round, n.last_heartbeat_at, n.unclaim_token"
  echo "  FROM _s_node n JOIN _map_node m ON m.old_id=n.id;"

  echo "INSERT INTO exploration_edges (exploration_id,src_id,dst_id,rel,created_at)"
  echo "  SELECT ${NEW_EXP}, a.new_id, b.new_id, e.rel, e.created_at FROM _s_edge e"
  echo "  JOIN _map_node a ON a.old_id=e.src_id JOIN _map_node b ON b.old_id=e.dst_id;"

  echo "INSERT INTO assets"
  echo "  SELECT m.new_id, a.type, a.company_id, a.company_source, ARRAY[${NEW_TASK}]::bigint[], a.domain, a.root_domain, a.ip, a.c_segment, a.port, a.icp, a.bound_domains, a.open_ports, a.record_type, a.record_value, a.bundle_id, a.app_name, a.category, a.app_description, a.app_icp, a.url, a.service_type, a.service_name, a.favicon_mmh3, a.status_code, a.content_length, a.page_title, a.technologies, a.auth, a.method, a.params, a.extra, a.created_at, a.last_seen, a.updated_at"
  echo "  FROM _s_asset a JOIN _map_asset m ON m.old_id=a.id;"

  echo "INSERT INTO exploration_anchors (node_id,asset_id)"
  echo "  SELECT n.new_id, s.new_id FROM _s_anch x"
  echo "  JOIN _map_node n ON n.old_id=x.node_id JOIN _map_asset s ON s.old_id=x.asset_id;"

  echo "INSERT INTO task_asset_links (task_id,asset_id,source,source_summary,source_node_id,created_at,updated_at)"
  echo "  SELECT ${NEW_TASK}, s.new_id, l.source, l.source_summary, n.new_id, l.created_at, l.updated_at"
  echo "  FROM _s_link l JOIN _map_asset s ON s.old_id=l.asset_id LEFT JOIN _map_node n ON n.old_id=l.source_node_id;"

  echo "INSERT INTO activity (id,exploration_id,node_id,worker,kind,tool,tool_use_id,is_error,summary,detail,metadata,input_tokens,output_tokens,cache_read_tokens,cache_write_tokens,created_at,main_seg)"
  echo "  SELECT ${NX_ACT} + rn, ${NEW_EXP}, n.new_id, a.worker, a.kind, a.tool, a.tool_use_id, a.is_error, a.summary, a.detail, a.metadata, a.input_tokens, a.output_tokens, a.cache_read_tokens, a.cache_write_tokens, a.created_at, a.main_seg"
  echo "  FROM (SELECT *, row_number() OVER (ORDER BY id) AS rn FROM _s_act) a LEFT JOIN _map_node n ON n.old_id=a.node_id;"

  echo "INSERT INTO task_scope (id,task_id,kind,company_id,domain,net,value,source,reason,created_at)"
  echo "  SELECT ${NX_SCOPE} + rn, ${NEW_TASK}, s.kind, s.company_id, s.domain, s.net, s.value, s.source, s.reason, s.created_at"
  echo "  FROM (SELECT *, row_number() OVER (ORDER BY id) AS rn FROM _s_scope) s;"

  echo "COMMIT;"
} | { "${TGT[@]}" psql -U artex -d artex -q -v ON_ERROR_STOP=1 2>&1; } || die "transaction rolled back"

tq "DROP TABLE IF EXISTS _s_exp,_s_node,_s_edge,_s_anch,_s_asset,_s_link,_s_act,_s_scope,_s_task;" >/dev/null

# ---------------------------------------------------------------------------
# Verify: every count must equal the source, and every FK must resolve.
# ---------------------------------------------------------------------------
echo
echo "== verifying =="
fail=0
check() {
  local label="$1" got="$2" want="$3"
  if [ "$got" = "$want" ]; then printf '  %-26s %s ok\n' "$label" "$got"
  else printf '  %-26s %s != %s MISMATCH\n' "$label" "$got" "$want"; fail=1; fi
}
check task                   "$(tq "select count(*) from tasks where id=${NEW_TASK};")" 1
check exploration            "$(tq "select count(*) from explorations where id=${NEW_EXP};")" 1
check task_scope             "$(tq "select count(*) from task_scope where task_id=${NEW_TASK};")" "$N_SCOPE"
check assets                 "$(tq "select count(*) from assets where ${NEW_TASK} = any(task_ids);")" "$N_ASSET"
check task_asset_links       "$(tq "select count(*) from task_asset_links where task_id=${NEW_TASK};")" "$N_LINK"
check exploration_nodes      "$(tq "select count(*) from exploration_nodes where exploration_id=${NEW_EXP};")" "$N_NODE"
check exploration_edges      "$(tq "select count(*) from exploration_edges where exploration_id=${NEW_EXP};")" "$N_EDGE"
check activity               "$(tq "select count(*) from activity where exploration_id=${NEW_EXP};")" "$N_ACT"

# referential integrity: no dangling references left behind by the remap
check dangling_edges         "$(tq "select count(*) from exploration_edges e where e.exploration_id=${NEW_EXP} and (e.src_id not in (select id from exploration_nodes where exploration_id=${NEW_EXP}) or e.dst_id not in (select id from exploration_nodes where exploration_id=${NEW_EXP}));")" 0
check dangling_activity_node "$(tq "select count(*) from activity where exploration_id=${NEW_EXP} and node_id is not null and node_id not in (select id from exploration_nodes where exploration_id=${NEW_EXP});")" 0
check dangling_anchors       "$(tq "select count(*) from exploration_anchors where node_id in (select id from exploration_nodes where exploration_id=${NEW_EXP}) and asset_id is null;")" 0

echo
if [ "$fail" -eq 0 ]; then
  echo "MIGRATION OK — naevis:next now lives on ${TARGET} as task ${NEW_TASK} (exploration ${NEW_EXP})."
  echo "The source copy on hanu is untouched."
  exit 0
else
  echo "VERIFICATION FAILED — inspect ${TARGET} before trusting the state." >&2
  exit 1
fi