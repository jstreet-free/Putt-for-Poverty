#!/bin/sh
# Run by `npm run test:emulator`, inside the Firestore emulator. The rules
# tests and the API tests use different projects there, so they run side by
# side; either one failing fails the run.
node --test test/firestore-rules.test.mjs &
rules=$!
tsx --test --test-concurrency=1 test/*.emulator.ts
api=$?
wait "$rules" && exit "$api"
exit 1
