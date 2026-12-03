#!/usr/bin/env bash
# Concurrent load: concurrency.sh <base-url> <path> <requests> <parallel>
BASE="$1"; PATHQ="$2"; N="$3"; C="$4"
JAR="$(mktemp)"
curl -s -c "$JAR" -b "$JAR" "$BASE/api/auth/csrf" > /dev/null
XSRF=$(awk '$6=="XSRF-TOKEN"{print $7}' "$JAR")
curl -s -c "$JAR" -b "$JAR" -H "Content-Type: application/json" -H "X-XSRF-TOKEN: $XSRF" \
  -d '{"email":"admin@chmsu.edu.ph","password":"Admin@2026"}' "$BASE/api/auth/login" > /dev/null
export JAR XSRF BASE PATHQ
start=$(date +%s.%N)
seq "$N" | xargs -P "$C" -I{} sh -c 'curl -s -o /dev/null -w "%{time_total} %{http_code}\n" -b "$JAR" -H "X-XSRF-TOKEN: $XSRF" "$BASE$PATHQ"' > "$JAR.out"
end=$(date +%s.%N)
sort -n "$JAR.out" | awk -v n="$N" -v c="$C" -v p="$PATHQ" -v s="$start" -v e="$end" '
  {t[NR]=$1; if ($2!="200") bad++}
  END {printf "%-36s n=%d c=%d  p50=%6.0f ms  p95=%6.0f ms  max=%6.0f ms  throughput=%5.1f req/s  non-200=%d\n",
       p, n, c, t[int(NR*0.5)]*1000, t[int(NR*0.95)]*1000, t[NR]*1000, n/(e-s), bad+0}'
rm -f "$JAR" "$JAR.out"
