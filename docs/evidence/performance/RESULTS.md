# Performance and mobile check — raw results (25 November 2026)

These are the raw figures behind section 15 of the [Technical Documentation](../../TECHNICAL-DOCUMENTATION.md#15-non-functional-requirements).

**Environment:** Core i5-8350U, 12 GB RAM, SATA SSD, Windows 11, Node 24.14.0. Production build (`npm run build`, `npm start`), SQLite, one process. Requests were sent from the same machine, so there is no network time.

## How to reproduce

All runs use copies of the database; the real `dev.db` is never touched.

```bash
python -I scale_db.py server/prisma/dev.db /tmp/db5k.db 5000      # clone seed records up to 5,000
cd server && DATABASE_URL="file:/tmp/db5k.db" PORT=4100 NODE_ENV=production \
  UPLOAD_DIR=/tmp/up LOG_DIR=/tmp/logs LOGIN_RATE_LIMIT_MAX=1000 node src/index.js &
bash bench.sh http://localhost:4100 n=5000                          # median of 3-7 runs per call
bash concurrency.sh http://localhost:4100 "/api/students?pageSize=20" 300 25
```

`bench.sh` uses student id 61, the first seeded record in the copied database. Change it if your ids differ. Each run of `POST /api/validation/run` writes results into the copy.

## Single requests (median and maximum, ms)

```
n=60     GET    /api/health                                      median=    3.5 ms  max=    6.3 ms
n=60     GET    /api/auth/me                                     median=   11.6 ms  max=   19.7 ms
n=60     GET    /api/lookups                                     median=   17.3 ms  max=   26.8 ms
n=60     GET    /api/students?pageSize=20                        median=   39.6 ms  max=   58.2 ms
n=60     GET    /api/students?pageSize=20&search=Reyes           median=   15.7 ms  max=   29.2 ms
n=60     GET    /api/students?pageSize=20&recordStatus=FLAGGED   median=   14.0 ms  max=   35.7 ms
n=60     GET    /api/students/61                                 median=   39.2 ms  max=   43.8 ms
n=60     GET    /api/dashboard                                   median=   50.2 ms  max=  345.4 ms
n=60     GET    /api/validation/flags?pageSize=25                median=   18.9 ms  max=   35.7 ms
n=60     GET    /api/reports/flagged?format=json                 median=   51.1 ms  max=   86.4 ms
n=60     GET    /api/reports/flagged?format=pdf                  median=  341.8 ms  max=  449.7 ms
n=60     GET    /api/reports/validation-summary?format=pdf       median=  146.6 ms  max=  152.8 ms
n=60     POST   /api/students/61/validate                        median=   44.7 ms  max=   50.5 ms
n=60     POST   /api/validation/run                              980.8 ms (second run; first 2,698.7 ms)
n=60     GET    /api/students/export                             64.0 ms

n=5000   GET    /api/health                                      median=    3.8 ms  max=  160.4 ms
n=5000   GET    /api/auth/me                                     median=    9.3 ms  max=   30.8 ms
n=5000   GET    /api/lookups                                     median=   14.6 ms  max=   22.5 ms
n=5000   GET    /api/students?pageSize=20                        median=   26.9 ms  max=   88.3 ms
n=5000   GET    /api/students?pageSize=20&search=Reyes           median=   39.9 ms  max=   93.7 ms
n=5000   GET    /api/students?pageSize=20&recordStatus=FLAGGED   median=   21.4 ms  max=   31.3 ms
n=5000   GET    /api/students/61                                 median=  867.6 ms  max= 1113.7 ms
n=5000   GET    /api/dashboard                                   median=  770.2 ms  max=  959.2 ms
n=5000   GET    /api/validation/flags?pageSize=25                median=   18.9 ms  max=   23.5 ms
n=5000   POST   /api/students/61/validate                        median=  880.5 ms  max=  994.6 ms
n=5000   POST   /api/validation/run                              510,078.7 ms (first run: creates flags for 4,940 cloned records)
n=5000   GET    /api/students/export                             3,215.9 ms (1.28 MB)
-- after the first batch run (2,676 records with problems, 3,350 open flags) --
n=5000b  GET    /api/dashboard                                   median= 1826.0 ms  max= 2053.7 ms
n=5000b  GET    /api/reports/flagged?format=json                 median= 1783.1 ms  max= 1852.1 ms  (1.68 MB)
n=5000b  GET    /api/reports/flagged?format=pdf                  median= 5582.7 ms  max= 6646.0 ms  (560 KB)
n=5000b  GET    /api/reports/validation-summary?format=pdf       median= 4124.2 ms  max= 4397.8 ms
n=5000b  POST   /api/students/61/validate                        median=  697.6 ms  max=  706.8 ms
n=5000b  POST   /api/validation/run                              171,296.9 ms (steady state)
n=5000b  GET    /api/students/export                             4,098.4 ms

n=20000  GET    /api/health                                      median=    1.7 ms  max=    1.9 ms
n=20000  GET    /api/auth/me                                     median=    3.2 ms  max=    5.0 ms
n=20000  GET    /api/lookups                                     median=    9.7 ms  max=   21.5 ms
n=20000  GET    /api/students?pageSize=20                        median=   34.5 ms  max=  277.5 ms
n=20000  GET    /api/students?pageSize=20&search=Reyes           median=   37.2 ms  max=   47.3 ms
n=20000  GET    /api/students?pageSize=20&recordStatus=FLAGGED   median=   29.2 ms  max=   29.8 ms
n=20000  GET    /api/students/61                                 median= 1275.4 ms  max= 1462.7 ms
n=20000  GET    /api/dashboard                                   median= 1220.6 ms  max= 3112.9 ms  (*)
n=20000  GET    /api/validation/flags?pageSize=25                median=   10.2 ms  max=   13.2 ms  (*)
n=20000  POST   /api/students/61/validate                        median= 1083.3 ms  max= 1226.9 ms
n=20000  GET    /api/students/export                             4,608.8 ms (5.2 MB)
(*) batch validation not run at 20,000, so only the 60 seed records had flags
```

## Concurrent requests (20,000 records)

```
/api/students?pageSize=20             n=300 c=25  p50=    53 ms  p95=   107 ms  max=   201 ms  non-200=0
/api/students?pageSize=20&search=Cruz n=300 c=25  p50=    76 ms  p95=   115 ms  max=   225 ms  non-200=0
/api/students/61                      n=40  c=10  p50=  5793 ms  p95= 11086 ms  max= 12314 ms  non-200=0
```

The test client starts one `curl` process per request, and on Windows that start-up limits throughput, so only the latencies are meaningful here.

## Built client (`client/dist`)

```
index.js     564,122 bytes   gzip 171,200
index.css    331,933 bytes   gzip  50,276
Inter Latin   48,256 bytes   (woff2, already compressed)
Icons font   134,012 bytes   (woff2, already compressed)
Served without compression; /assets cached for 1 hour (Cache-Control: public, max-age=3600)
```

## Security headers returned by the API

```
Content-Security-Policy: default-src 'self'; ... object-src 'none'; frame-ancestors 'self'; upgrade-insecure-requests
Strict-Transport-Security: max-age=31536000; includeSubDomains
X-Content-Type-Options: nosniff
X-Frame-Options: SAMEORIGIN
Referrer-Policy: no-referrer
Cache-Control: no-store            (all /api responses)
```

## Mobile check (Chromium, signed in as registrar and as a student)

| Width | Login | Dashboard | Records | Record detail | Verification | Reports | Duplicates | Portal |
|-------|:-----:|:---------:|:-------:|:-------------:|:------------:|:-------:|:----------:|:------:|
| 360 × 740 | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✘ scrolls 18 px | ✔ |
| 390 × 844 | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ |
| 768 × 1024 | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ |

✔ = no sideways page scrolling. See `m360-duplicates.png` for the one defect.
