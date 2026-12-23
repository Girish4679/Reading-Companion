#!/bin/zsh
# Finishes Qwen's questions, then its reviewer test. Both resume from saved work, so a crash or a
# closed lid only loses the section in progress.
cd "${0:A:h}/.."
retry() { for n in {1..30}; do "$@" && return 0; echo "stopped (try $n), resuming in 30s"; sleep 30; done; return 1; }
while pgrep -f '^/usr/local/bin/node .*src/generate.ts qwen' >/dev/null; do sleep 10; done
retry npm run -s generate qwen && retry npm run -s review-test qwen && npm run -s report
