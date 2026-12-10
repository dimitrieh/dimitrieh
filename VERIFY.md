## How to check that this key is mine

```
U0zXgkwit6qWzRpypCFDobB7FYJGx3HBHlEk27BhyWImP2derIWHTF2f
```

[keys.txt](keys.txt) lists my keys and accounts, and is signed with this key. It also names my commit key: a second key that signs my code changes (commits) on GitHub and GitLab.

The key is on my accounts:

| | Account | Where to check |
|---|---|---|
| <img src="icons/website.png" width="16"> | [dimitr.ie](https://dimitr.ie) | [dimitr.ie/keys.txt](https://dimitr.ie/keys.txt) |
| <img src="icons/github.svg" width="16"> | [github.com/dimitrieh](https://github.com/dimitrieh) | [keys.txt](keys.txt) in this repository |
| <img src="icons/gitlab.svg" width="16"> | [gitlab.com/dimitrieh](https://gitlab.com/dimitrieh) | my commit key (check 4) |
| <img src="icons/bluesky.svg" width="16"> | [@dimitr.ie](https://bsky.app/profile/dimitr.ie) | pinned post |
| <img src="icons/mastodon.svg" width="16"> | [@dimitrieh@mastodon.social](https://mastodon.social/@dimitrieh) | pinned post |
| <img src="icons/hackernews.svg" width="16"> | [dimitrieh](https://news.ycombinator.com/user?id=dimitrieh) | profile "about" |
| <img src="icons/dns.svg" width="16"> | DNS of dimitr.ie | TXT record on `_key.dimitr.ie` |
| <img src="icons/linkedin.svg" width="16"> | [in/dimitrieh](https://www.linkedin.com/in/dimitrieh/) | named in [keys.txt](keys.txt) |

### In your browser

[Run the check](https://trynix.dev/?pkg=bash&pkg=curl&pkg=coreutils&pkg=gnugrep&pkg=gnutar&pkg=gzip&pkg=git&pkg=openssh&run=curl%20-fsSLo%20%2Ftmp%2Fverify.sh%20https%3A%2F%2Fraw.githubusercontent.com%2Fdimitrieh%2Fdimitrieh%2Fmain%2Fverify.sh%20%26%26%20bash%20%2Ftmp%2Fverify.sh&boot=1). This starts a small Linux system inside your browser tab and runs [verify.sh](verify.sh), which explains each step. At the end it tells you whether all four checks passed. Nothing is installed on your computer.

### On your own computer

You need curl, git and [minisign 2.0 or newer](https://github.com/jedisct1/minisign/releases/latest). Version 0.12, still common in Linux package managers, can't check this key. Run these in order, in an empty folder:

**1. Is this key posted on my accounts?**

Downloads each place where I publish the key and looks for it.

```sh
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
```

**2. Is keys.txt signed with this key, and unchanged?**

Downloads keys.txt and its signature from my website and checks them with the key. If minisign says verified, I made the file and it is unchanged.

```sh
rm -f keys.txt keys.txt.minisig2
curl -fsSL -O https://dimitr.ie/keys.txt -O https://dimitr.ie/keys.txt.minisig2
minisign -V -P U0zXgkwit6qWzRpypCFDobB7FYJGx3HBHlEk27BhyWImP2derIWHTF2f -m keys.txt -x keys.txt.minisig2
```

**3. Was keys.txt signed in the last 13 months?**

Reads the signing date from the signature that check 2 confirmed. I re-sign keys.txt every year, so an older copy may be out of date.

```sh
signed=$(sed -n 's/^trusted comment: timestamp:\([0-9]*\).*/\1/p' keys.txt.minisig2)
days=$(( ($(date +%s) - ${signed:?no date}) / 86400 ))
echo "signed $days days ago"
[ "$days" -le 365 ] || echo "note: more than a year ago, I should re-sign it soon"
[ "$days" -le 395 ] || echo "MISSING: signed more than 13 months ago, so it may be out of date"
```

**4. Do GitHub and GitLab show the commit key from keys.txt?**

Takes my commit key from keys.txt (there must be exactly one) and asks GitHub and GitLab whether my accounts use it.

```sh
KEY=$(awk '/^(ssh|ecdsa|sk)-/ { n++; k = $2 } END { if (n == 1) print k }' keys.txt)
has() {
  if p=$(curl -fsL "$2"); then
    printf '%s' "$p" | grep -qF "${KEY:?no key}" && echo "found on $1" || echo "MISSING on $1"
  else echo "NO ANSWER from $1"; fi
}
has GitHub https://api.github.com/users/dimitrieh/ssh_signing_keys
has GitLab https://gitlab.com/api/v4/users/489558/keys
```

**5. Is the latest change to this repository signed with that commit key?**

Downloads this repository and checks that its latest change holds the same keys.txt and is signed with the commit key.

```sh
KEY=$(awk '/^(ssh|ecdsa|sk)-/ { n++; k = $1 " " $2 } END { if (n == 1) print k }' keys.txt)
echo "hi@dimitr.ie ${KEY:?no key}" > allowed_signers
git clone -q --branch main https://github.com/dimitrieh/dimitrieh repo
[ "$(git -C repo rev-parse HEAD:keys.txt)" = "$(git hash-object keys.txt)" ] && echo "same keys.txt" || echo "MISSING: this keys.txt is not in the latest change"
git -C repo -c gpg.ssh.allowedSignersFile="$PWD/allowed_signers" verify-commit HEAD 2>&1 | grep 'Good "git" signature for hi@dimitr.ie' || echo "MISSING: no good signature from the commit key"
```
