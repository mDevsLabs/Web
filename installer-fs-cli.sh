#!/bin/bash
# Installation de FS-CLI en une commande (macOS Apple Silicon et Intel, Linux) : Node.js vérifié, FS-CLI, connexion au compte
# France Student, panneau dans les éditeurs (VS Code, Cursor, Antigravity…), app Claude de bureau si elle est installée.
# « bash installer-fs-cli.sh --essai » affiche les commandes sans rien installer.
set -u
PKG="https://github.com/0xBlxck/fs-cli/archive/refs/heads/main.tar.gz"
RUN=""
[ "${1:-}" = "--essai" ] && RUN="echo [essai]"
OS="$(uname -s)"

echo
echo "  Installation de FS-CLI (client communautaire de France Student)"
echo "  ----------------------------------------------------------------"
echo

# 1. Node.js 20 ou plus récent
node_ok() { command -v node >/dev/null 2>&1 && [ "$(node -p 'process.versions.node.split(".")[0]' 2>/dev/null || echo 0)" -ge 20 ]; }
if node_ok; then
  echo "1/5  Node.js : déjà installé ($(node -v))."
elif [ "$OS" = "Darwin" ] && command -v brew >/dev/null 2>&1; then
  echo "1/5  Node.js absent ou trop ancien : installation avec Homebrew…"
  $RUN brew install node
else
  echo "1/5  Node.js absent ou trop ancien (il faut la version 20 ou plus récente)."
  if [ "$OS" = "Darwin" ]; then
    echo "     Installe la version LTS depuis https://nodejs.org (sur un Mac M1/M2/M3/M4, prends ARM64), ou Homebrew (https://brew.sh) puis « brew install node »."
  else
    echo "     Installe la version LTS : « nvm install --lts » (https://github.com/nvm-sh/nvm) ou le paquet nodejs de ta distribution, version 20 ou plus."
  fi
  echo "     Puis relance ce fichier."
  [ -n "$RUN" ] || exit 1
fi
if [ -z "$RUN" ] && ! node_ok; then
  echo
  echo "  Node.js n'est toujours pas utilisable. Ouvre un nouveau terminal puis relance ce fichier."
  exit 1
fi

# 2. FS-CLI (archive GitHub : git n'est pas nécessaire). Jamais sudo : npm écrit dans ~/.local si le dossier global est protégé.
echo "2/5  FS-CLI…"
if [ -z "$RUN" ]; then
  PREFIX="$(npm config get prefix 2>/dev/null || echo /usr/local)"
  if [ ! -w "$PREFIX/lib" ] 2>/dev/null || [ ! -w "$PREFIX/bin" ] 2>/dev/null; then
    echo "     Le dossier global de npm ($PREFIX) est protégé : npm écrira dans ~/.local (sans sudo)."
    mkdir -p "$HOME/.local"
    npm config set prefix "$HOME/.local"
    case "$OS" in Darwin) PROFILE="$HOME/.zprofile" ;; *) PROFILE="$HOME/.bashrc" ;; esac
    grep -qs 'HOME/.local/bin' "$PROFILE" || printf '\nexport PATH="$HOME/.local/bin:$PATH"\n' >> "$PROFILE"
    export PATH="$HOME/.local/bin:$PATH"
  fi
fi
if ! $RUN npm install -g "$PKG"; then
  echo
  echo "  L'installation de FS-CLI n'a pas marché. Vérifie ta connexion internet puis relance ce fichier."
  exit 1
fi
command -v fs-cli >/dev/null 2>&1 || export PATH="$HOME/.local/bin:$PATH"

# 3. Compte France Student
echo "3/5  Connexion à ton compte France Student…"
$RUN fs-cli --login

# 4. Panneau dans les éditeurs
echo "4/5  Panneau FS-CLI dans tes éditeurs (VS Code, Cursor, Antigravity…)…"
$RUN fs-cli --vscode

# 5. App Claude de bureau (si elle est installée) : seulement si tu le veux
APP=""
if [ "$OS" = "Darwin" ]; then
  { [ -d "/Applications/Claude.app" ] || [ -d "$HOME/Applications/Claude.app" ]; } && APP="oui"
else
  command -v claude-desktop >/dev/null 2>&1 && APP="oui"
fi
if [ -z "$APP" ]; then
  echo "5/5  App Claude de bureau : pas installée, étape passée."
elif [ -n "$RUN" ]; then
  echo "[essai] question : brancher l'app Claude sur France Student, puis : fs-cli app-install"
else
  printf "5/5  L'app Claude de bureau est installée. La brancher sur France Student ? (o/N) "
  read -r REP
  case "$REP" in o|O|oui|OUI|y|Y) fs-cli app-install ;; *) echo "     Plus tard : fs-cli app-install" ;; esac
fi

# Ce qui est en place, élément par élément (même liste que la fenêtre de Windows)
echo
$RUN fs-cli installation --texte || true
echo
echo "  Terminé !"
echo "  - Dans un terminal, dans le dossier de ton projet : fs-cli"
echo "  - Dans VS Code, Cursor ou Antigravity : le panneau FS-CLI (recharge la fenêtre si besoin)"
echo "  - Mise à jour : fs-cli update · état de l'installation : fs-cli installation"
echo
