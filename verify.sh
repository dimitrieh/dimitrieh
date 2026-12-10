#!/bin/sh
# verify.sh: checks that my public key really belongs to me (github.com/dimitrieh).
#
# The five checks below are in VERIFY.md too, word for word, so you can also run them by hand.
# CI fails if VERIFY.md and this file ever differ (.github/verify-md-matches-verify-sh.sh).
#
# Run it with:  sh verify.sh
# Needs curl, git 2.34+ and ssh-keygen (OpenSSH 8.2+). On Linux it fetches minisign 2.0.1 itself.

set -u
export GIT_TERMINAL_PROMPT=0   # never stop to ask for a password
if [ -t 1 ]; then
  b=$(printf '\033[1m') d=$(printf '\033[2m') c=$(printf '\033[36m') g=$(printf '\033[32m') r=$(printf '\033[31m') n=$(printf '\033[0m')
else
  b= d= c= g= r= n=
fi

# Show a command, then run it.
run() { printf '  %s$ %s%s\n' "$c" "$1" "$n"; eval "$1"; }

# Print each line of standard input, indented by $1.
indent() { while IFS= read -r line; do printf '  %s%s\n' "$1" "$line"; done; }

# One check: print the question, what it does and its commands, run them, then say yes or no.
# It counts as "no" if the last command fails or anything prints MISSING or NO ANSWER.
total=0 failed=0 ok=0 skip=
step() {
  total=$((total + 1)); cmd=$(cat)
  printf '\n%s%s. %s%s\n  %s%s%s\n' "$b" "$total" "$1" "$n" "$d" "$2" "$n"
  if [ -n "$skip" ]; then
    printf '  %s- skipped: %s%s\n' "$r" "$skip" "$n"; failed=$((failed + 1)); ok=0; return
  fi
  printf '%s\n' "$cmd" | indent "$c"; printf '%s' "$n"
  out=$(eval "$cmd" 2>&1); rc=$?
  [ -n "$out" ] && printf '%s\n' "$out" | indent '> '
  case $out in *MISSING*|*"NO ANSWER"*) rc=1 ;; esac
  if [ "$rc" -eq 0 ]; then
    ok=1; printf '  %s✓ yes%s\n' "$g" "$n"
  else
    ok=0; failed=$((failed + 1)); printf '  %s✗ no%s\n' "$r" "$n"
  fi
}

printf '%sChecking that this key belongs to dimitrieh%s\n' "$b" "$n"
t=$(mktemp -d) && cd "$t" || exit 1
printf '%sWorking in %s. Nothing outside this folder is changed.%s\n' "$d" "$PWD" "$n"

printf '\n%s0. Get minisign, the program that checks signatures%s\n' "$b" "$n"
if minisign -v 2>/dev/null | grep -q 'minisign [2-9]'; then
  printf '  using %s\n' "$(minisign -v)"
elif [ "$(uname -s)" = Linux ]; then
  arch=$(uname -m); [ "$arch" = arm64 ] && arch=aarch64
  printf '  %sDownload it and make sure it is the exact file its author published:%s\n' "$d" "$n"
  run 'curl -fsSLO https://github.com/jedisct1/minisign/releases/download/2.0.1/minisign-2.0.1-linux.tar.gz'
  run 'echo "a6e6f0eb5affcd13b730fcd04acc0537c9260ef03eee0b510af2c35255c4273d  minisign-2.0.1-linux.tar.gz" | sha256sum -c' || exit 1
  run "tar -xzf minisign-2.0.1-linux.tar.gz 2>/dev/null; PATH=\$PWD/minisign-linux/$arch:\$PATH"
  minisign -v 2>/dev/null | grep -q 'minisign [2-9]' || { printf '  %sCould not get minisign for %s.%s\n' "$r" "$arch" "$n"; exit 1; }
  printf '  using %s\n' "$(minisign -v)"
else
  printf '  Install minisign 2.0 or newer first: https://github.com/jedisct1/minisign/releases/latest\n'
  exit 1
fi

step "Is this key posted on my accounts?" "Downloads each place where I publish the key and looks for it." <<'EOF'
KEY=U0zXgkwit6qWzRpypCFDobB7FYJGx3HBHlEk27BhyWImP2derIWHTF2f
has() {
  if p=$(curl -fsL "$2"); then
    printf '%s' "$p" | grep -qF "${KEY:?no key}" && echo "found on $1" || echo "MISSING on $1"
  else echo "NO ANSWER from $1"; fi
}
has "my website" https://dimitr.ie/keys.txt
has GitHub https://raw.githubusercontent.com/dimitrieh/dimitrieh/main/keys.txt
has Bluesky "https://public.api.bsky.app/xrpc/app.bsky.feed.getAuthorFeed?actor=did:plc:wrpgeugoqqoqje2umqig2kvb&includePins=true&limit=1"
has Mastodon "https://mastodon.social/api/v1/accounts/113527207510557398/statuses?pinned=true"
has "Hacker News" https://hacker-news.firebaseio.com/v0/user/dimitrieh.json
has "DNS of dimitr.ie" "https://dns.google/resolve?name=_key.dimitr.ie&type=TXT"
EOF

step "Is keys.txt signed with this key, and unchanged?" "Downloads keys.txt and its signature from my website and checks them with the key. If minisign says verified, I made the file and it is unchanged." <<'EOF'
rm -f keys.txt keys.txt.minisig2
curl -fsSL -O https://dimitr.ie/keys.txt -O https://dimitr.ie/keys.txt.minisig2
minisign -V -P U0zXgkwit6qWzRpypCFDobB7FYJGx3HBHlEk27BhyWImP2derIWHTF2f -m keys.txt -x keys.txt.minisig2
EOF
[ "$ok" = 1 ] || skip="needs the keys.txt that check 2 could not confirm"

step "Was keys.txt signed in the last 13 months?" "Reads the signing date from the signature that check 2 confirmed. I re-sign keys.txt every year, so an older copy may be out of date." <<'EOF'
signed=$(sed -n 's/^trusted comment: timestamp:\([0-9]*\).*/\1/p' keys.txt.minisig2)
days=$(( ($(date +%s) - ${signed:?no date}) / 86400 ))
echo "signed $days days ago"
[ "$days" -le 365 ] || echo "note: more than a year ago, I should re-sign it soon"
[ "$days" -le 395 ] || echo "MISSING: signed more than 13 months ago, so it may be out of date"
EOF

step "Do GitHub and GitLab show the commit key from keys.txt?" "Takes my commit key from keys.txt (there must be exactly one) and asks GitHub and GitLab whether my accounts use it." <<'EOF'
KEY=$(awk '/^(ssh|ecdsa|sk)-/ { n++; k = $2 } END { if (n == 1) print k }' keys.txt)
has() {
  if p=$(curl -fsL "$2"); then
    printf '%s' "$p" | grep -qF "${KEY:?no key}" && echo "found on $1" || echo "MISSING on $1"
  else echo "NO ANSWER from $1"; fi
}
has GitHub https://api.github.com/users/dimitrieh/ssh_signing_keys
has GitLab https://gitlab.com/api/v4/users/489558/keys
EOF

step "Is the latest change to this repository signed with that commit key?" "Downloads this repository and checks that its latest change holds the same keys.txt and is signed with the commit key." <<'EOF'
KEY=$(awk '/^(ssh|ecdsa|sk)-/ { n++; k = $1 " " $2 } END { if (n == 1) print k }' keys.txt)
echo "hi@dimitr.ie ${KEY:?no key}" > allowed_signers
git clone -q --branch main https://github.com/dimitrieh/dimitrieh repo
[ "$(git -C repo rev-parse HEAD:keys.txt)" = "$(git hash-object keys.txt)" ] && echo "same keys.txt" || echo "MISSING: this keys.txt is not in the latest change"
git -C repo -c gpg.ssh.allowedSignersFile="$PWD/allowed_signers" verify-commit HEAD 2>&1 | grep 'Good "git" signature for hi@dimitr.ie' || echo "MISSING: no good signature from the commit key"
EOF

echo
if [ "$failed" -eq 0 ]; then
  printf '%s✓ All %s checks passed: the key is on my accounts, it signed keys.txt this year, and keys.txt names the key that signs my commits.%s\n' "$g" "$total" "$n"
else
  printf '%s✗ %s of %s checks failed or could not finish. Do not rely on this key until they all pass.%s\n' "$r" "$failed" "$total" "$n"
  exit 1
fi
