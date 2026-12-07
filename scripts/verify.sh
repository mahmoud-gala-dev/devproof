#!/usr/bin/env bash
# Everything CI would run, in the order that fails fastest.
set -euo pipefail

echo "==> build"
pnpm -r build

echo "==> typecheck"
pnpm -r typecheck

echo "==> tests"
pnpm test
