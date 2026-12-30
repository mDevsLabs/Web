/**
 * Générateur du script d'installation cURL officiel de mAICLI.
 *
 * Servi publiquement sur `/install.sh` (`curl -fsSL https://mai-officiel.vercel.app/install.sh | bash`).
 * Chaque artefact téléchargé depuis GitHub Releases (`mDevsLabs/Web`) est vérifié par empreinte
 * SHA-256 et taille contre `installer-manifest.json` avant toute installation.
 */

export const INSTALL_SCRIPT_CONTENT_TYPE = "text/plain; charset=utf-8";

// Utilise un marqueur inoffensif pour éviter l'interpolation JS sur `${...}` tout
// en gardant le script Bash 100 % lisible sans double-échappement.
export const INSTALL_SCRIPT_SH = String.raw`#!/usr/bin/env bash
set -euo pipefail

# ─────────────────────────────────────────────────────────────────────────────
# Installeur officiel mAICLI — https://mai-officiel.vercel.app
# Usage :
#   curl -fsSL https://mai-officiel.vercel.app/install.sh | bash
#   curl -fsSL https://mai-officiel.vercel.app/install.sh | bash -s -- --desktop
# ─────────────────────────────────────────────────────────────────────────────

MAI_REPO="mDevsLabs/Web"
MAI_SITE_URL="https://mai-officiel.vercel.app"
MAI_RELEASES_API="@DOLLAR@{MAI_RELEASES_API_URL:-https://api.github.com/repos/@DOLLAR@{MAI_REPO}/releases}"
MAI_INSTALL_DIR="@DOLLAR@{MAI_INSTALL_DIR:-$HOME/.mai/bin}"
MAI_DESKTOP_DIR="@DOLLAR@{MAI_DESKTOP_DIR:-$HOME/.local/bin}"

TARGET_CLI=1
TARGET_DESKTOP=0
REQUESTED_VERSION="@DOLLAR@{MAI_VERSION:-}"
NO_MODIFY_PATH=0
ASSUME_YES=0
CUSTOM_BINARY=""
OS_NAME=""
ARCH_NAME=""
TMP_DIR=""
IS_TTY=0

init_colors() {
  if [[ -n "@DOLLAR@{NO_COLOR:-}" || "@DOLLAR@{TERM:-}" == "dumb" ]] || [[ ! -t 1 && -z "@DOLLAR@{FORCE_COLOR:-}" ]]; then
    C_RESET=""
    C_BOLD=""
    C_DIM=""
    C_CYAN=""
    C_PURPLE=""
    C_BLUE=""
    C_GREEN=""
    C_YELLOW=""
    C_RED=""
    C_GRAY=""
    IS_TTY=0
  else
    C_RESET=$'\033[0m'
    C_BOLD=$'\033[1m'
    C_DIM=$'\033[2m'
    C_CYAN=$'\033[38;2;56;189;248m'
    C_PURPLE=$'\033[38;2;168;85;247m'
    C_BLUE=$'\033[38;2;96;165;250m'
    C_GREEN=$'\033[38;2;52;211;153m'
    C_YELLOW=$'\033[38;2;251;191;36m'
    C_RED=$'\033[38;2;248;113;113m'
    C_GRAY=$'\033[38;2;148;163;184m'
    IS_TTY=1
  fi
}

cleanup() {
  if [[ -n "@DOLLAR@{TMP_DIR:-}" && -d "@DOLLAR@{TMP_DIR}" ]]; then
    rm -rf "@DOLLAR@{TMP_DIR}" >/dev/null 2>&1 || true
  fi
}
trap cleanup EXIT INT TERM

print_banner() {
  printf "\n"
  printf "  %s╭──────────────────────────────────────────────────────────────╮%s\n" "@DOLLAR@{C_DIM}@DOLLAR@{C_CYAN}" "@DOLLAR@{C_RESET}"
  printf "  %s│%s  %smAICLI%s            %s·  Assistant de développement IA et CLI%s    %s│%s\n" \
    "@DOLLAR@{C_DIM}@DOLLAR@{C_CYAN}" "@DOLLAR@{C_RESET}" \
    "@DOLLAR@{C_BOLD}@DOLLAR@{C_PURPLE}" "@DOLLAR@{C_RESET}" \
    "@DOLLAR@{C_GRAY}" "@DOLLAR@{C_RESET}" \
    "@DOLLAR@{C_DIM}@DOLLAR@{C_CYAN}" "@DOLLAR@{C_RESET}"
  printf "  %s│%s  %s%s%s                             %s│%s\n" \
    "@DOLLAR@{C_DIM}@DOLLAR@{C_CYAN}" "@DOLLAR@{C_RESET}" \
    "@DOLLAR@{C_DIM}" "@DOLLAR@{MAI_SITE_URL}" "@DOLLAR@{C_RESET}" \
    "@DOLLAR@{C_DIM}@DOLLAR@{C_CYAN}" "@DOLLAR@{C_RESET}"
  printf "  %s╰──────────────────────────────────────────────────────────────╯%s\n" "@DOLLAR@{C_DIM}@DOLLAR@{C_CYAN}" "@DOLLAR@{C_RESET}"
  printf "\n"
}

step() {
  local index="$1"
  local total="$2"
  local message="$3"
  printf "  %s[%s/%s]%s %s%s%s\n" "@DOLLAR@{C_CYAN}" "@DOLLAR@{index}" "@DOLLAR@{total}" "@DOLLAR@{C_RESET}" "@DOLLAR@{C_BOLD}" "@DOLLAR@{message}" "@DOLLAR@{C_RESET}"
}

ok() {
  printf "        %s✓%s %s\n" "@DOLLAR@{C_GREEN}" "@DOLLAR@{C_RESET}" "$1"
}

info() {
  printf "        %s·%s %s%s%s\n" "@DOLLAR@{C_BLUE}" "@DOLLAR@{C_RESET}" "@DOLLAR@{C_GRAY}" "$1" "@DOLLAR@{C_RESET}"
}

warn() {
  printf "        %s!%s %s%s%s\n" "@DOLLAR@{C_YELLOW}" "@DOLLAR@{C_RESET}" "@DOLLAR@{C_YELLOW}" "$1" "@DOLLAR@{C_RESET}" >&2
}

fail() {
  printf "\n  %s✗ Erreur :%s %s\n\n" "@DOLLAR@{C_RED}@DOLLAR@{C_BOLD}" "@DOLLAR@{C_RESET}" "$1" >&2
  if [[ -n "@DOLLAR@{2:-}" ]]; then
    printf "    %s%s%s\n\n" "@DOLLAR@{C_GRAY}" "$2" "@DOLLAR@{C_RESET}" >&2
  fi
  exit 1
}

usage() {
  init_colors
  print_banner
  printf "%sUtilisation :%s\n" "@DOLLAR@{C_BOLD}" "@DOLLAR@{C_RESET}"
  printf "  curl -fsSL %s/install.sh | bash\n" "@DOLLAR@{MAI_SITE_URL}"
  printf "  curl -fsSL %s/install.sh | bash -s -- [options]\n\n" "@DOLLAR@{MAI_SITE_URL}"
  printf "%sOptions :%s\n" "@DOLLAR@{C_BOLD}" "@DOLLAR@{C_RESET}"
  printf "  %s--cli%s              Installer le binaire en ligne de commande « mai » (par défaut)\n" "@DOLLAR@{C_CYAN}" "@DOLLAR@{C_RESET}"
  printf "  %s--desktop%s          Installer l'application bureau mAICLI (DMG macOS / AppImage Linux / EXE Windows)\n" "@DOLLAR@{C_CYAN}" "@DOLLAR@{C_RESET}"
  printf "  %s--all%s              Installer mAICLI (CLI « mai » + application bureau)\n" "@DOLLAR@{C_CYAN}" "@DOLLAR@{C_RESET}"
  printf "  %s-v, --version V%s    Installer une version précise (ex. 0.9.7)\n" "@DOLLAR@{C_CYAN}" "@DOLLAR@{C_RESET}"
  printf "  %s-b, --binary PATH%s  Installer un binaire/archive local déjà téléchargé\n" "@DOLLAR@{C_CYAN}" "@DOLLAR@{C_RESET}"
  printf "  %s--no-modify-path%s   Ne pas modifier ~/.zshrc, ~/.bashrc ou config.fish\n" "@DOLLAR@{C_CYAN}" "@DOLLAR@{C_RESET}"
  printf "  %s-y, --yes%s          Mode non interactif (accepter les valeurs par défaut)\n" "@DOLLAR@{C_CYAN}" "@DOLLAR@{C_RESET}"
  printf "  %s-h, --help%s         Afficher cette aide\n\n" "@DOLLAR@{C_CYAN}" "@DOLLAR@{C_RESET}"
  printf "%sVariables d'environnement :%s\n" "@DOLLAR@{C_BOLD}" "@DOLLAR@{C_RESET}"
  printf "  MAI_INSTALL_DIR     Dossier cible pour « mai » (défaut : ~/.mai/bin)\n"
  printf "  MAI_VERSION         Version cible (ex. 0.9.7)\n"
  printf "  NO_COLOR            Désactiver les couleurs ANSI\n\n"
}

parse_args() {
  local desktop_explicit=0
  local cli_explicit=0
  while [[ $# -gt 0 ]]; do
    case "$1" in
      --cli)
        cli_explicit=1
        TARGET_CLI=1
        shift
        ;;
      --desktop)
        desktop_explicit=1
        TARGET_DESKTOP=1
        shift
        ;;
      --all|--with-desktop)
        cli_explicit=1
        desktop_explicit=1
        TARGET_CLI=1
        TARGET_DESKTOP=1
        shift
        ;;
      -v|--version)
        if [[ -z "@DOLLAR@{2:-}" ]]; then
          fail "Option $1 : veuillez indiquer un numéro de version."
        fi
        REQUESTED_VERSION="@DOLLAR@{2#v}"
        shift 2
        ;;
      -b|--binary)
        if [[ -z "@DOLLAR@{2:-}" ]]; then
          fail "Option $1 : veuillez indiquer un chemin."
        fi
        CUSTOM_BINARY="$2"
        shift 2
        ;;
      --no-modify-path)
        NO_MODIFY_PATH=1
        shift
        ;;
      -y|--yes)
        ASSUME_YES=1
        shift
        ;;
      -h|--help)
        usage
        exit 0
        ;;
      *)
        fail "Option inconnue : $1" "Lancez avec --help pour voir les options disponibles."
        ;;
    esac
  done
  if [[ "@DOLLAR@{desktop_explicit}" -eq 1 && "@DOLLAR@{cli_explicit}" -eq 0 ]]; then
    TARGET_CLI=0
  fi
}

require_cmd() {
  command -v "$1" >/dev/null 2>&1
}

detect_platform() {
  local raw_os raw_arch
  raw_os="$(uname -s)"
  raw_arch="$(uname -m)"

  case "@DOLLAR@{raw_os}" in
    Darwin) OS_NAME="darwin" ;;
    Linux) OS_NAME="linux" ;;
    MINGW*|MSYS*|CYGWIN*) OS_NAME="windows" ;;
    *) fail "Système d'exploitation non pris en charge : @DOLLAR@{raw_os}" "Systèmes supportés : macOS, Linux et Windows (Git Bash / WSL)." ;;
  esac

  case "@DOLLAR@{raw_arch}" in
    x86_64|amd64) ARCH_NAME="x64" ;;
    arm64|aarch64) ARCH_NAME="arm64" ;;
    *) fail "Architecture processeur non prise en charge : @DOLLAR@{raw_arch}" ;;
  esac

  # Sur Apple Silicon sous Rosetta, cibler l'architecture arm64 native si possible.
  if [[ "@DOLLAR@{OS_NAME}" == "darwin" && "@DOLLAR@{ARCH_NAME}" == "x64" ]]; then
    if [[ "$(sysctl -n sysctl.proc_translated 2>/dev/null || echo 0)" == "1" ]]; then
      ARCH_NAME="arm64"
    fi
  fi
}

download_file() {
  local url="$1"
  local dest="$2"
  local label="$3"
  # SEC-24 : validation stricte URL (https + hôtes officiels, pas d'injection d'options).
  if [[ "$url" != https://* || "$url" == -* ]]; then
    fail "URL refusée par sécurité : @DOLLAR@{url}"
  fi
  local host
  host="$(printf "%s" "$url" | sed -E 's|^https://([^/:?#]+).*|\1|' | tr '[:upper:]' '[:lower:]')"
  case "$host" in
    api.github.com|github.com|objects.githubusercontent.com|release-assets.githubusercontent.com) ;;
    *) fail "Hôte de téléchargement non autorisé : @DOLLAR@{host}" ;;
  esac
  if [[ "@DOLLAR@{IS_TTY}" -eq 1 ]]; then
    info "Téléchargement de @DOLLAR@{label}…"
    curl --proto '=https' --proto-redir '=https' --max-time 300 --max-filesize 262144000 -fL --retry 3 --retry-delay 2 --progress-bar -o "@DOLLAR@{dest}" -- "@DOLLAR@{url}" \
      || fail "Impossible de télécharger @DOLLAR@{label}" "URL : @DOLLAR@{url}"
  else
    curl --proto '=https' --proto-redir '=https' --max-time 300 --max-filesize 262144000 -fsSL --retry 3 --retry-delay 2 -o "@DOLLAR@{dest}" -- "@DOLLAR@{url}" \
      || fail "Impossible de télécharger @DOLLAR@{label}" "URL : @DOLLAR@{url}"
  fi
}

compute_sha256() {
  local file="$1"
  if require_cmd sha256sum; then
    sha256sum "$file" | awk '{print tolower($1)}'
  elif require_cmd shasum; then
    shasum -a 256 "$file" | awk '{print tolower($1)}'
  elif require_cmd openssl; then
    openssl dgst -sha256 "$file" | awk '{print tolower($NF)}'
  elif require_cmd python3; then
    python3 -c 'import hashlib,sys; print(hashlib.sha256(open(sys.argv[1],"rb").read()).hexdigest())' "$file"
  else
    fail "Aucun outil disponible pour calculer SHA-256 (sha256sum, shasum, openssl ou python3 requis)."
  fi
}

parse_release_field() {
  local json_file="$1"
  local asset_name="$2"
  local mode="$3"

  if require_cmd python3; then
    python3 - "$json_file" "$asset_name" "$mode" <<'PY'
import json, sys
with open(sys.argv[1], "r", encoding="utf-8") as fh:
    data = json.load(fh)
asset_name, mode = sys.argv[2], sys.argv[3]
if mode == "tag":
    print(data.get("tag_name") or data.get("name") or "")
elif mode == "manifest_url":
    for a in data.get("assets", []):
        if a.get("name") == "installer-manifest.json":
            print(a.get("browser_download_url", ""))
            break
elif mode == "asset_url":
    for a in data.get("assets", []):
        if a.get("name") == asset_name:
            print(a.get("browser_download_url", ""))
            break
elif mode == "manifest_entry":
    for f in data.get("files", []):
        if f.get("name") == asset_name:
            print(f"{f.get('sha256', '')}|{f.get('size', 0)}")
            break
PY
    return 0
  fi

  if require_cmd node; then
    node -e '
      const fs = require("node:fs");
      const [file, name, mode] = process.argv.slice(1);
      const data = JSON.parse(fs.readFileSync(file, "utf8"));
      if (mode === "tag") console.log(data.tag_name || data.name || "");
      else if (mode === "manifest_url") {
        const a = (data.assets || []).find((x) => x.name === "installer-manifest.json");
        console.log(a ? a.browser_download_url : "");
      } else if (mode === "asset_url") {
        const a = (data.assets || []).find((x) => x.name === name);
        console.log(a ? a.browser_download_url : "");
      } else if (mode === "manifest_entry") {
        const f = (data.files || []).find((x) => x.name === name);
        if (f) console.log((f.sha256 || "") + "|" + (f.size || 0));
      }
    ' "$json_file" "$asset_name" "$mode"
    return 0
  fi

  if require_cmd jq; then
    case "$mode" in
      tag) jq -r '.tag_name // .name // ""' "$json_file" ;;
      manifest_url) jq -r '.assets[]? | select(.name == "installer-manifest.json") | .browser_download_url' "$json_file" | head -n1 ;;
      asset_url) jq -r --arg n "$asset_name" '.assets[]? | select(.name == $n) | .browser_download_url' "$json_file" | head -n1 ;;
      manifest_entry) jq -r --arg n "$asset_name" '.files[]? | select(.name == $n) | "\(.sha256 // "")|\(.size // 0)"' "$json_file" | head -n1 ;;
    esac
    return 0
  fi

  fail "python3, node ou jq est requis pour analyser les métadonnées de release JSON."
}

verify_asset_sha256() {
  local manifest_json="$1"
  local asset_name="$2"
  local file_path="$3"

  local entry expected_sha expected_size actual_sha actual_size
  entry="$(parse_release_field "$manifest_json" "$asset_name" "manifest_entry")"
  expected_sha="$(printf "%s" "$entry" | cut -d'|' -f1 | tr '[:upper:]' '[:lower:]')"
  expected_size="$(printf "%s" "$entry" | cut -d'|' -f2)"

  if [[ ! "@DOLLAR@{expected_sha}" =~ ^[a-f0-9]{64}$ ]]; then
    fail "Empreinte SHA-256 absente dans installer-manifest.json pour @DOLLAR@{asset_name}." \
      "Installation interrompue par mesure de sécurité."
  fi

  actual_sha="$(compute_sha256 "$file_path")"
  if [[ "@DOLLAR@{actual_sha}" != "@DOLLAR@{expected_sha}" ]]; then
    fail "Vérification SHA-256 échouée pour @DOLLAR@{asset_name}." \
      "Attendu : @DOLLAR@{expected_sha} | Reçu : @DOLLAR@{actual_sha}"
  fi

  if [[ -n "@DOLLAR@{expected_size}" && "@DOLLAR@{expected_size}" -gt 0 ]]; then
    actual_size="$(wc -c < "$file_path" | tr -d ' ')"
    if [[ "@DOLLAR@{actual_size}" != "@DOLLAR@{expected_size}" ]]; then
      fail "Taille inattendue pour @DOLLAR@{asset_name} (@DOLLAR@{actual_size} octets au lieu de @DOLLAR@{expected_size})."
    fi
  fi

  ok "Intégrité SHA-256 vérifiée (@DOLLAR@{actual_sha:0:12}…)"
}

resolve_cli_asset() {
  local release_json="$1"
  local -a candidates=()
  case "@DOLLAR@{OS_NAME}-@DOLLAR@{ARCH_NAME}" in
    darwin-arm64) candidates=("mai-cli-darwin-arm64.tar.gz") ;;
    darwin-x64)   candidates=("mai-cli-darwin-x64.tar.gz") ;;
    linux-x64)    candidates=("mai-cli-linux-x64-baseline.tar.gz") ;;
    linux-arm64)  candidates=("mai-cli-linux-arm64.tar.gz") ;;
    windows-x64)  candidates=("mai-cli-windows-x64-baseline.zip") ;;
    *) fail "Combinaison OS/architecture non supportée pour mAI CLI : @DOLLAR@{OS_NAME}/@DOLLAR@{ARCH_NAME}" ;;
  esac

  for cand in "@DOLLAR@{candidates[@]}"; do
    local url
    url="$(parse_release_field "$release_json" "$cand" "asset_url")"
    if [[ -n "$url" ]]; then
      printf "%s|%s" "$cand" "$url"
      return 0
    fi
  done

  fail "L'archive « @DOLLAR@{candidates[0]} » n'est pas encore publiée dans cette release." \
    "Consultez https://github.com/@DOLLAR@{MAI_REPO}/releases pour les architectures disponibles."
}

resolve_desktop_asset() {
  local release_json="$1"
  local -a candidates=()
  case "@DOLLAR@{OS_NAME}-@DOLLAR@{ARCH_NAME}" in
    darwin-arm64) candidates=("maicli-desktop-mac-arm64.dmg" "maicli-desktop-darwin-arm64.dmg" "maicli-desktop-mac-arm64.zip" "mai-code-desktop-mac-arm64.dmg" "mai-code-desktop-darwin-arm64.dmg" "mai-code-desktop-mac-arm64.zip") ;;
    darwin-x64)   candidates=("maicli-desktop-mac-x64.dmg" "maicli-desktop-darwin-x64.dmg" "mai-code-desktop-mac-x64.dmg" "mai-code-desktop-darwin-x64.dmg") ;;
    linux-x64)    candidates=("maicli-desktop-linux-x64.AppImage" "maicli-desktop-linux-x86_64.AppImage" "mai-code-desktop-linux-x64.AppImage" "mai-code-desktop-linux-x86_64.AppImage") ;;
    windows-x64)  candidates=("maicli-desktop-win-x64.exe" "maicli-desktop-windows-x64.exe" "mai-code-desktop-win-x64.exe" "mai-code-desktop-windows-x64.exe") ;;
    *) fail "Application bureau mAICLI non disponible via script pour @DOLLAR@{OS_NAME}/@DOLLAR@{ARCH_NAME}." \
         "Téléchargez manuellement depuis @DOLLAR@{MAI_SITE_URL}/site/downloads" ;;
  esac

  for cand in "@DOLLAR@{candidates[@]}"; do
    local url
    url="$(parse_release_field "$release_json" "$cand" "asset_url")"
    if [[ -n "$url" ]]; then
      printf "%s|%s" "$cand" "$url"
      return 0
    fi
  done

  fail "Paquet mAICLI Desktop introuvable dans cette release pour @DOLLAR@{OS_NAME}/@DOLLAR@{ARCH_NAME}." \
    "Téléchargez manuellement depuis @DOLLAR@{MAI_SITE_URL}/site/downloads"
}

add_to_path() {
  if [[ "@DOLLAR@{NO_MODIFY_PATH}" -eq 1 ]]; then
    info "Ajout automatique au PATH ignoré (--no-modify-path)."
    return 0
  fi
  if [[ ":@DOLLAR@{PATH}:" == *":@DOLLAR@{MAI_INSTALL_DIR}:"* ]]; then
    ok "@DOLLAR@{MAI_INSTALL_DIR} est déjà présent dans votre PATH"
    return 0
  fi

  # SEC-24 : refuser tout métacaractère shell dans MAI_INSTALL_DIR avant écriture dans le profil shell.
  if [[ "@DOLLAR@{MAI_INSTALL_DIR}" =~ [\"\'\`\$\;\|\&\<\>\\] ]]; then
    fail "MAI_INSTALL_DIR contient des caractères interdits : @DOLLAR@{MAI_INSTALL_DIR}"
  fi
  local shell_name config_file path_line
  shell_name="$(basename "@DOLLAR@{SHELL:-bash}")"
  if [[ "@DOLLAR@{MAI_INSTALL_DIR}" == "$HOME/.mai/bin" ]]; then
    path_line='export PATH="$HOME/.mai/bin:$PATH"'
  else
    path_line="export PATH='@DOLLAR@{MAI_INSTALL_DIR}':\"\$PATH\""
  fi

  case "@DOLLAR@{shell_name}" in
    fish)
      config_file="@DOLLAR@{XDG_CONFIG_HOME:-$HOME/.config}/fish/config.fish"
      path_line="fish_add_path @DOLLAR@{MAI_INSTALL_DIR}"
      ;;
    zsh)
      config_file="@DOLLAR@{ZDOTDIR:-$HOME}/.zshrc"
      ;;
    bash)
      if [[ "@DOLLAR@{OS_NAME}" == "darwin" && -f "$HOME/.bash_profile" ]]; then
        config_file="$HOME/.bash_profile"
      else
        config_file="$HOME/.bashrc"
      fi
      ;;
    *)
      config_file="$HOME/.profile"
      ;;
  esac

  mkdir -p "$(dirname "@DOLLAR@{config_file}")"
  touch "@DOLLAR@{config_file}"
  if ! grep -Fq "@DOLLAR@{MAI_INSTALL_DIR}" "@DOLLAR@{config_file}" && ! grep -Fq ".mai/bin" "@DOLLAR@{config_file}"; then
    {
      printf "\n# mai\n"
      printf "%s\n" "@DOLLAR@{path_line}"
    } >> "@DOLLAR@{config_file}"
    ok "PATH mis à jour dans @DOLLAR@{config_file}"
  else
    ok "PATH déjà configuré dans @DOLLAR@{config_file}"
  fi
}

install_cli() {
  local release_json="$1"
  local manifest_json="$2"
  local asset_name asset_url archive_path extract_dir bin_name bin_found target_bin

  bin_name="mai"
  [[ "@DOLLAR@{OS_NAME}" == "windows" ]] && bin_name="mai.exe"

  mkdir -p "@DOLLAR@{MAI_INSTALL_DIR}"
  target_bin="@DOLLAR@{MAI_INSTALL_DIR}/@DOLLAR@{bin_name}"

  if [[ -n "@DOLLAR@{CUSTOM_BINARY}" ]]; then
    [[ -e "@DOLLAR@{CUSTOM_BINARY}" ]] || fail "Fichier local introuvable : @DOLLAR@{CUSTOM_BINARY}"
    extract_dir="@DOLLAR@{TMP_DIR}/extract-local"
    mkdir -p "@DOLLAR@{extract_dir}"
    if [[ "@DOLLAR@{CUSTOM_BINARY}" == *.tar.gz || "@DOLLAR@{CUSTOM_BINARY}" == *.tgz ]]; then
      tar -xzf "@DOLLAR@{CUSTOM_BINARY}" -C "@DOLLAR@{extract_dir}"
      bin_found="$(find "@DOLLAR@{extract_dir}" -type f -name "@DOLLAR@{bin_name}" | head -n1)"
    elif [[ "@DOLLAR@{CUSTOM_BINARY}" == *.zip ]]; then
      unzip -oq "@DOLLAR@{CUSTOM_BINARY}" -d "@DOLLAR@{extract_dir}"
      bin_found="$(find "@DOLLAR@{extract_dir}" -type f -name "@DOLLAR@{bin_name}" | head -n1)"
    else
      bin_found="@DOLLAR@{CUSTOM_BINARY}"
    fi
    [[ -n "@DOLLAR@{bin_found}" && -f "@DOLLAR@{bin_found}" ]] || fail "Binaire « @DOLLAR@{bin_name} » introuvable dans @DOLLAR@{CUSTOM_BINARY}"
  else
    local resolved
    resolved="$(resolve_cli_asset "$release_json")"
    asset_name="$(printf "%s" "$resolved" | cut -d'|' -f1)"
    asset_url="$(printf "%s" "$resolved" | cut -d'|' -f2-)"
    archive_path="@DOLLAR@{TMP_DIR}/@DOLLAR@{asset_name}"

    download_file "$asset_url" "$archive_path" "$asset_name"
    verify_asset_sha256 "$manifest_json" "$asset_name" "$archive_path"

    extract_dir="@DOLLAR@{TMP_DIR}/extract-cli"
    mkdir -p "@DOLLAR@{extract_dir}"
    if [[ "@DOLLAR@{asset_name}" == *.tar.gz ]]; then
      require_cmd tar || fail "La commande « tar » est requise pour extraire @DOLLAR@{asset_name}."
      tar -xzf "@DOLLAR@{archive_path}" -C "@DOLLAR@{extract_dir}"
    elif [[ "@DOLLAR@{asset_name}" == *.zip ]]; then
      if require_cmd unzip; then
        unzip -oq "@DOLLAR@{archive_path}" -d "@DOLLAR@{extract_dir}"
      elif require_cmd powershell.exe; then
        powershell.exe -NoProfile -Command "Expand-Archive -Path '@DOLLAR@{archive_path}' -DestinationPath '@DOLLAR@{extract_dir}' -Force"
      else
        fail "La commande « unzip » ou PowerShell est requise pour extraire @DOLLAR@{asset_name}."
      fi
    fi

    bin_found="$(find "@DOLLAR@{extract_dir}" -type f -name "@DOLLAR@{bin_name}" | head -n1)"
    [[ -n "@DOLLAR@{bin_found}" && -f "@DOLLAR@{bin_found}" ]] || fail "Binaire « @DOLLAR@{bin_name} » absent de l'archive @DOLLAR@{asset_name}."
  fi

  if [[ -x "@DOLLAR@{target_bin}" ]]; then
    local existing_ver
    existing_ver="$("@DOLLAR@{target_bin}" --version 2>/dev/null | head -n1 || true)"
    if [[ -n "@DOLLAR@{existing_ver}" ]]; then
      info "Mise à jour sur place de @DOLLAR@{existing_ver}"
    fi
  fi

  local staged="@DOLLAR@{target_bin}.tmp.$$"
  cp "@DOLLAR@{bin_found}" "@DOLLAR@{staged}"
  chmod +x "@DOLLAR@{staged}"
  mv -f "@DOLLAR@{staged}" "@DOLLAR@{target_bin}"
  ok "Binaire installé dans @DOLLAR@{target_bin}"

  add_to_path

  if "@DOLLAR@{target_bin}" --version >/dev/null 2>&1; then
    local installed_ver
    installed_ver="$("@DOLLAR@{target_bin}" --version | head -n1)"
    ok "Vérification exécutée : @DOLLAR@{installed_ver}"
  else
    ok "Installation de @DOLLAR@{bin_name} terminée"
  fi
}

install_desktop() {
  local release_json="$1"
  local manifest_json="$2"
  local resolved asset_name asset_url installer_path

  resolved="$(resolve_desktop_asset "$release_json")"
  asset_name="$(printf "%s" "$resolved" | cut -d'|' -f1)"
  asset_url="$(printf "%s" "$resolved" | cut -d'|' -f2-)"
  installer_path="@DOLLAR@{TMP_DIR}/@DOLLAR@{asset_name}"

  download_file "$asset_url" "$installer_path" "$asset_name"
  verify_asset_sha256 "$manifest_json" "$asset_name" "$installer_path"

  case "@DOLLAR@{OS_NAME}" in
    darwin)
      if [[ "@DOLLAR@{asset_name}" == *.dmg ]]; then
        local mount_point="@DOLLAR@{TMP_DIR}/dmg"
        mkdir -p "@DOLLAR@{mount_point}"
        hdiutil attach "@DOLLAR@{installer_path}" -nobrowse -quiet -mountpoint "@DOLLAR@{mount_point}" \
          || fail "Impossible de monter l'image disque @DOLLAR@{asset_name}."
        local app_src app_dest="/Applications/mAICLI.app" legacy_dest="/Applications/mAI Code.app"
        app_src="$(find "@DOLLAR@{mount_point}" -maxdepth 2 -name "*.app" | head -n1)"
        if [[ -n "@DOLLAR@{app_src}" ]]; then
          if [[ ! -w "/Applications" ]]; then
            app_dest="$HOME/Applications/mAICLI.app"
            legacy_dest="$HOME/Applications/mAI Code.app"
            mkdir -p "$HOME/Applications"
          fi
          if [[ -e "@DOLLAR@{app_dest}" && "@DOLLAR@{ASSUME_YES}" -ne 1 ]]; then
            printf "Remplacer @DOLLAR@{app_dest} ? (o/N) "
            read -r confirm_replace
            case "$confirm_replace" in
              o|O|oui|OUI|y|Y) ;;
              *) hdiutil detach "@DOLLAR@{mount_point}" -quiet || true; fail "Remplacement annulé par l'utilisateur." ;;
            esac
          fi
          rm -rf "@DOLLAR@{app_dest}" "@DOLLAR@{legacy_dest}"
          cp -R "@DOLLAR@{app_src}" "@DOLLAR@{app_dest}"
          hdiutil detach "@DOLLAR@{mount_point}" -quiet || true
          ok "Application mAICLI installée dans @DOLLAR@{app_dest}"
        else
          hdiutil detach "@DOLLAR@{mount_point}" -quiet || true
          fail "Aucun bundle .app trouvé dans @DOLLAR@{asset_name}."
        fi
      else
        local zip_dest="/Applications"
        if [[ ! -w "/Applications" ]]; then
          zip_dest="$HOME/Applications"
          mkdir -p "@DOLLAR@{zip_dest}"
        fi
        # SEC-27 : extraction dans un temporaire vérifié avant déplacement.
        local zip_stage="@DOLLAR@{TMP_DIR}/desktop-zip"
        mkdir -p "@DOLLAR@{zip_stage}"
        unzip -oq "@DOLLAR@{installer_path}" -d "@DOLLAR@{zip_stage}"
        local app_bundle
        app_bundle="$(find "@DOLLAR@{zip_stage}" -maxdepth 2 -name "*.app" | head -n1)"
        [[ -n "@DOLLAR@{app_bundle}" ]] || fail "Aucun bundle .app trouvé dans @DOLLAR@{asset_name}."
        local final_app="@DOLLAR@{zip_dest}/$(basename "@DOLLAR@{app_bundle}")"
        if [[ -e "@DOLLAR@{final_app}" && "@DOLLAR@{ASSUME_YES}" -ne 1 ]]; then
          printf "Remplacer @DOLLAR@{final_app} ? (o/N) "
          read -r confirm_replace
          case "$confirm_replace" in
            o|O|oui|OUI|y|Y) ;;
            *) fail "Remplacement annulé par l'utilisateur." ;;
          esac
        fi
        rm -rf "@DOLLAR@{final_app}"
        mv "@DOLLAR@{app_bundle}" "@DOLLAR@{final_app}"
        ok "Application mAICLI installée dans @DOLLAR@{final_app}"
      fi
      ;;
    linux)
      mkdir -p "@DOLLAR@{MAI_DESKTOP_DIR}"
      local desktop_bin="@DOLLAR@{MAI_DESKTOP_DIR}/maicli"
      cp "@DOLLAR@{installer_path}" "@DOLLAR@{desktop_bin}"
      chmod +x "@DOLLAR@{desktop_bin}"
      ln -sf "@DOLLAR@{desktop_bin}" "@DOLLAR@{MAI_DESKTOP_DIR}/mai-code" 2>/dev/null || true
      ok "mAICLI AppImage installé dans @DOLLAR@{desktop_bin}"
      if [[ ":@DOLLAR@{PATH}:" != *":@DOLLAR@{MAI_DESKTOP_DIR}:"* ]]; then
        info "Ajoutez @DOLLAR@{MAI_DESKTOP_DIR} à votre PATH ou lancez : @DOLLAR@{desktop_bin}"
      fi
      ;;
    windows)
      local downloads_dir="$HOME/Downloads"
      mkdir -p "@DOLLAR@{downloads_dir}"
      local win_target="@DOLLAR@{downloads_dir}/@DOLLAR@{asset_name}"
      cp "@DOLLAR@{installer_path}" "@DOLLAR@{win_target}"
      ok "Installateur enregistré dans @DOLLAR@{win_target}"
      info "Exécutez cet installateur pour finaliser l'installation de mAICLI Desktop."
      ;;
  esac
}

main() {
  init_colors
  parse_args "$@"
  print_banner

  require_cmd curl || fail "La commande « curl » est introuvable."
  detect_platform
  TMP_DIR="$(mktemp -d 2>/dev/null || mktemp -d -t mai-install)"

  local total_steps=3
  [[ "@DOLLAR@{TARGET_CLI}" -eq 1 && "@DOLLAR@{TARGET_DESKTOP}" -eq 1 ]] && total_steps=4

  step 1 "@DOLLAR@{total_steps}" "Détection de l'environnement"
  ok "Plateforme : @DOLLAR@{OS_NAME} (@DOLLAR@{ARCH_NAME})"
  if [[ -n "@DOLLAR@{CUSTOM_BINARY}" ]]; then
    ok "Source locale : @DOLLAR@{CUSTOM_BINARY}"
    step 2 2 "Installation locale"
    install_cli "" ""
    printf "\n  %s✓ Installation terminée !%s\n\n" "@DOLLAR@{C_GREEN}@DOLLAR@{C_BOLD}" "@DOLLAR@{C_RESET}"
    return 0
  fi

  step 2 "@DOLLAR@{total_steps}" "Récupération de la dernière version mDevsLabs/Web"
  local release_endpoint="@DOLLAR@{MAI_RELEASES_API}/latest"
  if [[ -n "@DOLLAR@{REQUESTED_VERSION}" ]]; then
    release_endpoint="@DOLLAR@{MAI_RELEASES_API}/tags/v@DOLLAR@{REQUESTED_VERSION}"
  fi
  local release_json="@DOLLAR@{TMP_DIR}/release.json"
  if ! curl -fsSL -H "Accept: application/vnd.github+json" -o "@DOLLAR@{release_json}" "@DOLLAR@{release_endpoint}"; then
    if [[ -n "@DOLLAR@{REQUESTED_VERSION}" ]]; then
      release_endpoint="@DOLLAR@{MAI_RELEASES_API}/tags/@DOLLAR@{REQUESTED_VERSION}"
      curl -fsSL -H "Accept: application/vnd.github+json" -o "@DOLLAR@{release_json}" "@DOLLAR@{release_endpoint}" \
        || fail "Version @DOLLAR@{REQUESTED_VERSION} introuvable sur GitHub Releases."
    else
      fail "Impossible de joindre l'API GitHub Releases (@DOLLAR@{MAI_REPO})."
    fi
  fi

  local tag_name manifest_url manifest_json
  tag_name="$(parse_release_field "@DOLLAR@{release_json}" "" "tag")"
  manifest_url="$(parse_release_field "@DOLLAR@{release_json}" "" "manifest_url")"
  [[ -n "@DOLLAR@{manifest_url}" ]] || fail "Manifeste « installer-manifest.json » absent de la release @DOLLAR@{tag_name}."
  manifest_json="@DOLLAR@{TMP_DIR}/installer-manifest.json"
  curl -fsSL -o "@DOLLAR@{manifest_json}" "@DOLLAR@{manifest_url}" || fail "Impossible de télécharger installer-manifest.json."
  ok "Version ciblée : @DOLLAR@{tag_name:-latest}"

  local current_step=3
  if [[ "@DOLLAR@{TARGET_CLI}" -eq 1 ]]; then
    step "@DOLLAR@{current_step}" "@DOLLAR@{total_steps}" "Installation de mAI CLI"
    install_cli "@DOLLAR@{release_json}" "@DOLLAR@{manifest_json}"
    current_step=$((current_step + 1))
  fi

  if [[ "@DOLLAR@{TARGET_DESKTOP}" -eq 1 ]]; then
    step "@DOLLAR@{current_step}" "@DOLLAR@{total_steps}" "Installation de mAICLI (Bureau)"
    install_desktop "@DOLLAR@{release_json}" "@DOLLAR@{manifest_json}"
  fi

  printf "\n"
  printf "  %s╭──────────────────────────────────────────────────────────────╮%s\n" "@DOLLAR@{C_GREEN}" "@DOLLAR@{C_RESET}"
  printf "  %s│%s  %s✓ mAICLI prêt à l'emploi !%s                                %s│%s\n" \
    "@DOLLAR@{C_GREEN}" "@DOLLAR@{C_RESET}" "@DOLLAR@{C_BOLD}@DOLLAR@{C_GREEN}" "@DOLLAR@{C_RESET}" "@DOLLAR@{C_GREEN}" "@DOLLAR@{C_RESET}"
  printf "  %s╰──────────────────────────────────────────────────────────────╯%s\n" "@DOLLAR@{C_GREEN}" "@DOLLAR@{C_RESET}"
  printf "\n"
  if [[ "@DOLLAR@{TARGET_CLI}" -eq 1 ]]; then
    printf "  %sProchaines étapes :%s\n" "@DOLLAR@{C_BOLD}" "@DOLLAR@{C_RESET}"
    if [[ ":@DOLLAR@{PATH}:" != *":@DOLLAR@{MAI_INSTALL_DIR}:"* && "@DOLLAR@{NO_MODIFY_PATH}" -eq 0 ]]; then
      printf "    %s1.%s Rechargez votre terminal ou exécutez : %sexport PATH=\"%s:\$PATH\"%s\n" \
        "@DOLLAR@{C_CYAN}" "@DOLLAR@{C_RESET}" "@DOLLAR@{C_DIM}" "@DOLLAR@{MAI_INSTALL_DIR}" "@DOLLAR@{C_RESET}"
      printf "    %s2.%s Connectez votre compte mAI :           %smai login%s\n" \
        "@DOLLAR@{C_CYAN}" "@DOLLAR@{C_RESET}" "@DOLLAR@{C_BOLD}" "@DOLLAR@{C_RESET}"
      printf "    %s3.%s Lancez mAICLI dans un projet :         %smai%s\n\n" \
        "@DOLLAR@{C_CYAN}" "@DOLLAR@{C_RESET}" "@DOLLAR@{C_BOLD}" "@DOLLAR@{C_RESET}"
    else
      printf "    %s1.%s Connectez votre compte mAI :           %smai login%s\n" \
        "@DOLLAR@{C_CYAN}" "@DOLLAR@{C_RESET}" "@DOLLAR@{C_BOLD}" "@DOLLAR@{C_RESET}"
      printf "    %s2.%s Lancez mAICLI dans un projet :         %smai%s\n\n" \
        "@DOLLAR@{C_CYAN}" "@DOLLAR@{C_RESET}" "@DOLLAR@{C_BOLD}" "@DOLLAR@{C_RESET}"
    fi
  fi
}

main "$@"
`.replaceAll("@DOLLAR@", "$");
