# Signing commits with SSH

[ADR-0021](../adr/0021-no-merge-wait-ssh-signed-commits.md) requires every commit to be signed
with an SSH key, and the `main` ruleset rejects unsigned commits. This guide sets that up once
per computer on macOS.

## Why SSH signing

- **Proof of authorship.** Anyone can set `user.name` and `user.email` in git to any value. A
  signature shows that the commit was made by someone who holds your private key, and GitHub
  marks it **Verified**.
- **Nothing extra to install.** macOS already has OpenSSH. GPG needs GnuPG, a pinentry program
  and its own key system.
- **Simple keys.** One small Ed25519 key file, protected by a passphrase held in the macOS
  keychain.

## Set-up (about five minutes)

### 1. Create a signing key

Use a separate key for signing only. Choose a passphrase when asked, and don't leave it empty:
the passphrase protects the key if the laptop is lost.

```bash
mkdir -p ~/.ssh && chmod 700 ~/.ssh
```

```bash
ssh-keygen -t ed25519 -C "FinaTrack commit signing" -f ~/.ssh/id_ed25519_signing
```

This creates `~/.ssh/id_ed25519_signing`, the private key, which never leaves the laptop, and
`~/.ssh/id_ed25519_signing.pub`, the public key, which you give to GitHub.

### 2. Keep the passphrase in the macOS keychain

This stops git asking for the passphrase on every commit:

```bash
ssh-add --apple-use-keychain ~/.ssh/id_ed25519_signing
```

After a restart the SSH agent starts empty. To reload the key from the keychain automatically,
add this line to `~/.zprofile`:

```bash
ssh-add --apple-load-keychain -q 2>/dev/null
```

### 3. Tell git to sign with it

```bash
git config --global gpg.format ssh
```

```bash
git config --global user.signingkey ~/.ssh/id_ed25519_signing.pub
```

```bash
git config --global commit.gpgsign true
```

```bash
git config --global tag.gpgsign true
```

The settings are called `gpg…` for historical reasons; `gpg.format ssh` makes git use SSH.

### 4. Let git verify signatures locally

Git needs a list of keys it trusts before `git log --show-signature` can check signatures:

```bash
echo "$(git config user.email) namespaces=\"git\" $(cat ~/.ssh/id_ed25519_signing.pub)" >> ~/.ssh/allowed_signers
```

```bash
git config --global gpg.ssh.allowedSignersFile ~/.ssh/allowed_signers
```

### 5. Add the key to GitHub as a signing key

1. Copy the public key: `pbcopy < ~/.ssh/id_ed25519_signing.pub`
2. On GitHub go to **Settings → SSH and GPG keys → New SSH key**.
3. Set **Key type** to **Signing Key**. The default, *Authentication Key*, won't verify
   commits.
4. Give it a title, for example "MacBook signing", paste the key and save.

The email in `git config user.email` must be a **verified** email on your GitHub account, or
GitHub shows the commit as *Unverified*.

### 6. Check it works

Make your next commit as usual, then:

```bash
git log --show-signature -1
```

You should see `Good "git" signature for <your email>`. After you push, the commit shows
**Verified** on GitHub.

Optional: under **Settings → SSH and GPG keys**, turn on **Flag unsigned commits as
unverified** (vigilant mode). GitHub then labels any unsigned commit under your name as
*Unverified*, so a forged one stands out.

## Troubleshooting

| Message | Cause | Fix |
| --- | --- | --- |
| `Couldn't load public key …: No such file or directory` | `user.signingkey` points at a file that doesn't exist | Check the path in `git config --global user.signingkey` |
| `Couldn't find key in agent` or a passphrase prompt on every commit | The agent was emptied by a restart | `ssh-add --apple-load-keychain`, and add the `~/.zprofile` line from step 2 |
| `No principal matched` in `git log --show-signature` | Your email isn't in `allowed_signers` | Repeat step 4 |
| Commit shows **Unverified** on GitHub | Key added as *Authentication* instead of *Signing*, or the commit email isn't verified on GitHub | Re-add the key as a Signing Key, or verify the email |
| `fatal: failed to write commit object` | Signing failed; the line above it says why | Fix that error; nothing was committed |

## A new laptop, a lost key or a leaked key

- **New laptop:** repeat this guide there. Each computer has its own key; don't copy private keys
  between machines.
- **Lost or leaked key:** delete it on GitHub under **Settings → SSH and GPG keys**, then create
  and add a new one with this guide. Remove its line from `~/.ssh/allowed_signers`.
- **Merging on GitHub:** use **Squash and merge**. GitHub signs the commit it creates with its own
  key, so it meets the `main` signature rule without your key.
