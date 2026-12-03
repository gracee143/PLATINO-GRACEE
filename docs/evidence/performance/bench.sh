#!/usr/bin/env bash
# Times SIRMS API calls against a running server. Usage: bench.sh <base-url> <label>
BASE="$1"; LABEL="$2"
JAR="$(mktemp)"
curl -s -c "$JAR" -b "$JAR" "$BASE/api/auth/csrf" > /dev/null
XSRF=$(awk '$6=="XSRF-TOKEN"{print $7}' "$JAR")
curl -s -c "$JAR" -b "$JAR" -H "Content-Type: application/json" -H "X-XSRF-TOKEN: $XSRF" \
  -d '{"email":"admin@chmsu.edu.ph","password":"Admin@2026"}' "$BASE/api/auth/login" > /dev/null

# median of N timed runs, in milliseconds
t() { # method path [n]
  local m="$1" p="$2" n="${3:-7}" out=()
  for _ in $(seq "$n"); do
    out+=("$(curl -s -o /dev/null -w '%{time_total} %{http_code} %{size_download}' -X "$m" \
      -b "$JAR" -c "$JAR" -H "X-XSRF-TOKEN: $XSRF" "$BASE$p")")
  done
  printf '%s\n' "${out[@]}" | sort -n | awk -v lab="$LABEL" -v m="$m" -v p="$p" -v n="$n" \
    '{a[NR]=$1; c=$2; s=$3} END{printf "%-8s %-6s %-48s median=%7.1f ms  max=%7.1f ms  status=%s  bytes=%s\n", lab, m, p, a[int((n+1)/2)]*1000, a[n]*1000, c, s}'
}

t GET  /api/health
t GET  /api/auth/me
t GET  /api/lookups
t GET  "/api/students?pageSize=20"
t GET  "/api/students?pageSize=20&search=Reyes"
t GET  "/api/students?pageSize=20&recordStatus=FLAGGED"
t GET  /api/students/61
t GET  /api/dashboard
t GET  "/api/validation/flags?pageSize=25"
t GET  "/api/reports/flagged?format=json" 3
t GET  "/api/reports/flagged?format=pdf" 3
t GET  "/api/reports/validation-summary?format=pdf" 3
t POST /api/students/61/validate 5
t POST /api/validation/run 1
t GET  /api/students/export 1
rm -f "$JAR"
