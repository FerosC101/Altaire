# TC-04 "slow" variant — not executed to completion

This is the **optional** variant of TC-04 (mock LLM mode `slow`, `ALTAIR_LLM_TIMEOUT_SECONDS=3`).
It was started and ran for approximately 16 minutes, reaching iteration 3 of 3 (the retry-and-sleep
cost of each LLM call is large: each attempt waits out the 3s timeout against the mock's 10s sleep,
then retries twice more with 1s+2s backoff, roughly 12s per LLM-calling agent call). It was killed
before completion to free the backend container for the required TC-05–TC-10 tests, which also
recreate the backend and would otherwise have corrupted this in-flight run.

Partial evidence (files `01`–`41` in this directory) shows the behavior working as expected up to
the point it was stopped: every observed `GET /api/analysis/{id}` response showed agents falling
back correctly (no hang, no crash), the pipeline advancing through iterations 1, 2 and into 3. No
anomaly was observed before the run was stopped.

The backend was manually recreated with default settings (`ALTAIR_LLM_PROVIDER=none`, mock mode
reset to `ok`) immediately after killing this run, before any other test proceeded.

The required (non-optional) TC-04 variant — LLM provider pointed at an unreachable port — ran to
completion separately; see `lab3/evidence/TC-04/`.
