#!/bin/sh
# Fails if the checks in README.md and verify.sh differ in any way:
# same questions, same explanations, same order, same commands, letter for letter.
set -eu
cd "$(dirname "$0")/.."
a=$(mktemp) b=$(mktemp)
trap 'rm -f "$a" "$b"' EXIT

# README.md:  **1. Question**  /  explanation line  /  ```sh ... ```
awk '/^\*\*[0-9]+\. .*\*\*$/ { q=$0; sub(/^\*\*[0-9]+\. /,"",q); sub(/\*\*$/,"",q); print "## " q; want=1; next }
     want==1 && NF && !/^```/ { print "> " $0; want=2; next }
     want && /^```sh$/ { inside=1; next }
     inside && /^```$/ { inside=0; want=0; next }
     inside { print }' README.md > "$a"

# verify.sh:  step "Question" "Explanation" <<'EOF'  ...  EOF
awk -v q="'" -F '"' '
     /^step / { if (NF != 5 || $1 != "step " || $3 != " " || $5 != " <<" q "EOF" q) { print "bad step line: " $0; bad=1; next }
                print "## " $2; print "> " $4; inside=1; next }
     inside && /^EOF$/ { inside=0; next }
     inside { print }
     END { exit bad }' verify.sh > "$b" || { cat "$b"; echo "verify.sh has a step line in the wrong format"; exit 1; }

[ -s "$b" ] || { echo "No checks found in verify.sh"; exit 1; }
if diff -u -L README.md -L verify.sh "$a" "$b"; then
  echo "README.md and verify.sh match ($(grep -c '^## ' "$b") checks)"
else
  echo "README.md and verify.sh differ, see above"; exit 1
fi
