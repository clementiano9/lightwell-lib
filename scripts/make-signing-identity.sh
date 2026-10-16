#!/usr/bin/env bash
# Creates a self-signed code-signing identity in a keychain so rebuilt binaries keep the same designated requirement.
# Usage: scripts/make-signing-identity.sh [--keychain <path|name>] [--name <cn>] [--trust] [--remove]
# --keychain defaults to login, the user's login keychain.
# --trust adds the codeSign trust setting for the current user (Touch ID or password prompt on the owner machine).
set -euo pipefail

NAME="Lightwell Local Signing"
KEYCHAIN="login"
TRUST=0
REMOVE=0

while [ $# -gt 0 ]; do
  case "$1" in
    --keychain) KEYCHAIN="${2:?--keychain needs a path}"; shift 2 ;;
    --name) NAME="${2:?--name needs a value}"; shift 2 ;;
    --trust) TRUST=1; shift ;;
    --remove) REMOVE=1; shift ;;
    *) echo "unknown option: $1" >&2; exit 2 ;;
  esac
done

# A path is used as is. "login" is the user's login keychain. Any other bare name is matched against `security list-keychains`.
resolve_keychain() {
  local given="$1" p base
  if [ -f "$given" ]; then printf '%s\n' "$given"; return 0; fi
  case "$given" in
    */*) return 1 ;;
    login)
      for p in "$HOME/Library/Keychains/login.keychain-db" "$HOME/Library/Keychains/login.keychain"; do
        [ -f "$p" ] && { printf '%s\n' "$p"; return 0; }
      done
      return 1 ;;
  esac
  while IFS= read -r p; do
    p="${p#"${p%%[![:space:]]*}"}"; p="${p#\"}"; p="${p%\"}"
    base="${p##*/}"; base="${base%.keychain-db}"; base="${base%.keychain}"
    if [ "$base" = "${given%.keychain-db}" ] && [ -f "$p" ]; then printf '%s\n' "$p"; return 0; fi
  done < <(security list-keychains 2>/dev/null)
  return 1
}

RESOLVED="$(resolve_keychain "$KEYCHAIN")" || { echo "keychain not found: $KEYCHAIN" >&2; exit 2; }
KEYCHAIN="$RESOLVED"

WORK="$(mktemp -d "${TMPDIR:-/tmp}/lw-ident.XXXXXX")"
trap 'rm -rf "$WORK"' EXIT

have_cert() { security find-certificate -c "$NAME" "$KEYCHAIN" >/dev/null 2>&1; }

if [ "$REMOVE" = 1 ]; then
  if have_cert; then
    security find-certificate -c "$NAME" -p "$KEYCHAIN" > "$WORK/cert.pem"
    security remove-trusted-cert "$WORK/cert.pem" >/dev/null 2>&1 || true
    while have_cert; do
      security delete-identity -c "$NAME" "$KEYCHAIN" >/dev/null 2>&1 || security delete-certificate -c "$NAME" "$KEYCHAIN" >/dev/null
    done
  fi
  echo "removed \"$NAME\" from $KEYCHAIN"
  exit 0
fi

if ! have_cert; then
  cat > "$WORK/openssl.cnf" <<CNF
[req]
distinguished_name = dn
x509_extensions = ext
prompt = no
[dn]
CN = $NAME
[ext]
basicConstraints = critical,CA:false
keyUsage = critical,digitalSignature
extendedKeyUsage = critical,codeSigning
subjectKeyIdentifier = hash
CNF
  openssl req -x509 -newkey rsa:2048 -nodes -days 3650 -sha256 \
    -config "$WORK/openssl.cnf" -keyout "$WORK/key.pem" -out "$WORK/cert.pem" 2>/dev/null
  # -legacy: macOS security cannot read the default OpenSSL 3 PKCS12 encryption.
  P12_PASS="lw-$$"
  if ! openssl pkcs12 -export -legacy -inkey "$WORK/key.pem" -in "$WORK/cert.pem" -name "$NAME" \
      -out "$WORK/id.p12" -passout "pass:$P12_PASS" 2>/dev/null; then
    openssl pkcs12 -export -inkey "$WORK/key.pem" -in "$WORK/cert.pem" -name "$NAME" \
      -out "$WORK/id.p12" -passout "pass:$P12_PASS"
  fi
  security import "$WORK/id.p12" -k "$KEYCHAIN" -P "$P12_PASS" -T /usr/bin/codesign >/dev/null
  if [ -n "${LW_KEYCHAIN_PASSWORD:-}" ]; then
    security set-key-partition-list -S apple-tool:,apple: -s -k "$LW_KEYCHAIN_PASSWORD" "$KEYCHAIN" >/dev/null 2>&1 || true
  fi
  echo "created \"$NAME\" in $KEYCHAIN"
else
  echo "\"$NAME\" already in $KEYCHAIN"
fi

if [ "$TRUST" = 1 ]; then
  security find-certificate -c "$NAME" -p "$KEYCHAIN" > "$WORK/cert.pem"
  security add-trusted-cert -p codeSign -k "$KEYCHAIN" "$WORK/cert.pem"
  echo "trusted \"$NAME\" for code signing"
fi
