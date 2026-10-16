# Source this file. lw_sign <path> <identifier> [entitlements-plist]
# Signs with the stable identity when it is usable, otherwise ad-hoc, and never fails the build.
# LIGHTWELL_SIGN_ID: identity name (default "Lightwell Local Signing").
# LIGHTWELL_SIGN_KEYCHAIN: search only this keychain (tests use it so the search list stays untouched).
LW_SIGN_DEFAULT_ID="Lightwell Local Signing"

lw_sign_warn() { echo "lw_sign: $*" >&2; }
lw_sign_oneline() { printf '%s' "$1" | tr '\n' ' ' | sed 's/ *$//'; }

lw_sign() {
  _lw_path=$1
  _lw_ident=$2
  _lw_ent=${3:-}
  _lw_name=${LIGHTWELL_SIGN_ID:-$LW_SIGN_DEFAULT_ID}
  _lw_kc=${LIGHTWELL_SIGN_KEYCHAIN:-}

  set -- --force --identifier "$_lw_ident"
  if [ -n "$_lw_ent" ]; then
    set -- "$@" --options runtime --entitlements "$_lw_ent"
  fi

  if [ -n "$_lw_kc" ]; then
    _lw_valid=$(security find-identity -v -p codesigning "$_lw_kc" 2>/dev/null || true)
  else
    _lw_valid=$(security find-identity -v -p codesigning 2>/dev/null || true)
  fi

  case "$_lw_valid" in
    *"\"$_lw_name\""*)
      if [ -n "$_lw_kc" ]; then
        _lw_err=$(codesign "$@" --sign "$_lw_name" --keychain "$_lw_kc" "$_lw_path" 2>&1) && return 0
      else
        _lw_err=$(codesign "$@" --sign "$_lw_name" "$_lw_path" 2>&1) && return 0
      fi
      lw_sign_warn "codesign refused identity \"$_lw_name\" ($(lw_sign_oneline "$_lw_err")); signing $_lw_ident ad-hoc (permissions will need re-granting after each build)"
      ;;
    *)
      lw_sign_warn "identity \"$_lw_name\" not found or not trusted; signing $_lw_ident ad-hoc (permissions will need re-granting after each build). Run scripts/make-signing-identity.sh --trust"
      ;;
  esac
  _lw_err=$(codesign "$@" --sign - "$_lw_path" 2>&1) || lw_sign_warn "ad-hoc signing of $_lw_path failed ($(lw_sign_oneline "$_lw_err"))"
  return 0
}
