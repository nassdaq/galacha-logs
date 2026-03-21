#!/usr/bin/env bash
set -euo pipefail

# ============================================================
# Galacha Logs — Deploy Script (Backend + SDK CDN)
# Usage:
#   ./deploy.sh              # deploy backend + sdk
#   ./deploy.sh backend      # backend only
#   ./deploy.sh sdk          # sdk only
# ============================================================

# === Configuration ===
SERVER="172.234.248.204"
SSH_KEY="$HOME/.ssh/id_rsa"
SSH_USER="root"

# Remote directories
REMOTE_API="/opt/galacha-api"
REMOTE_SDK="/opt/galacha-sdk"

# Domains
API_DOMAIN="api.galacha.me"
SDK_DOMAIN="sdk.galacha.me"

# Services
BINARY_NAME="galacha-api"
API_SERVICE="galacha-api"

# Ports
API_PORT=3001

# OrbStack Linux VM (amd64 Debian) for cross-compiling Rust
VM_NAME="builder"

SSH_CMD="ssh -i $SSH_KEY -o StrictHostKeyChecking=accept-new $SSH_USER@$SERVER"
SCP_CMD="scp -i $SSH_KEY -o StrictHostKeyChecking=accept-new"

# === Colors ===
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
RED='\033[0;31m'
CYAN='\033[0;36m'
NC='\033[0m'

log()  { echo -e "${GREEN}[DEPLOY]${NC} $1"; }
warn() { echo -e "${YELLOW}[WARN]${NC} $1"; }
fail() { echo -e "${RED}[ERROR]${NC} $1"; exit 1; }
step() { echo -e "\n${CYAN}━━━ $1 ━━━${NC}"; }

PROJECT_DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$PROJECT_DIR"

# === Determine what to deploy ===
TARGET="${1:-all}"

# ============================================================
# BACKEND
# ============================================================
deploy_backend() {
  step "Backend: Build"

  # Ensure OrbStack Linux VM exists
  if ! orbctl list 2>/dev/null | grep -q "$VM_NAME"; then
    log "Creating OrbStack amd64 Debian VM '$VM_NAME'..."
    orbctl create -a amd64 debian "$VM_NAME"

    log "Installing build dependencies..."
    orbctl run -m "$VM_NAME" -u root bash -c 'apt-get update && apt-get install -y build-essential pkg-config libssl-dev curl'

    log "Installing Rust toolchain..."
    orbctl run -m "$VM_NAME" bash -c 'curl --proto "=https" --tlsv1.2 -sSf https://sh.rustup.rs | sh -s -- -y'
  fi

  log "Building release binary inside Linux VM..."
  orbctl run -m "$VM_NAME" -p bash -c "
    source \$HOME/.cargo/env
    cd '$PROJECT_DIR'
    cargo build --release -p galacha-api
  "

  BINARY_PATH="target/release/$BINARY_NAME"
  [ -f "$BINARY_PATH" ] || fail "Binary not found at $BINARY_PATH"

  FILE_TYPE=$(file "$BINARY_PATH")
  echo "$FILE_TYPE" | grep -q "ELF.*x86-64" || fail "Binary is not Linux x86_64 ELF: $FILE_TYPE"
  log "Binary size: $(du -h "$BINARY_PATH" | cut -f1)"

  step "Backend: Upload"

  $SSH_CMD "mkdir -p $REMOTE_API/storage $REMOTE_API/migrations"

  $SCP_CMD "$BINARY_PATH" "$SSH_USER@$SERVER:$REMOTE_API/$BINARY_NAME.new"
  $SCP_CMD .env "$SSH_USER@$SERVER:$REMOTE_API/.env"
  $SCP_CMD migrations/*.sql "$SSH_USER@$SERVER:$REMOTE_API/migrations/"

  #if [ -f "GeoLite2-City.mmdb" ]; then
  #  log "Uploading GeoIP database..."
  #  $SCP_CMD GeoLite2-City.mmdb "$SSH_USER@$SERVER:$REMOTE_API/GeoLite2-City.mmdb"
  #fi

  step "Backend: Configure & Restart"

  $SSH_CMD bash -s << EOF
set -e

# ── systemd service ──
cat > /etc/systemd/system/${API_SERVICE}.service << 'UNIT'
[Unit]
Description=Galacha Logs API
After=network.target

[Service]
Type=simple
User=root
WorkingDirectory=${REMOTE_API}
ExecStart=${REMOTE_API}/${BINARY_NAME}
EnvironmentFile=${REMOTE_API}/.env
Restart=on-failure
RestartSec=5
StandardOutput=journal
StandardError=journal

[Install]
WantedBy=multi-user.target
UNIT

systemctl daemon-reload
systemctl enable ${API_SERVICE}

# ── Install Nginx if missing ──
if ! command -v nginx &>/dev/null; then
  echo "[DEPLOY] Installing Nginx and Certbot..."
  apt-get update
  apt-get install -y nginx certbot python3-certbot-nginx
fi

# ── Nginx reverse proxy (first-time only — don't overwrite certbot SSL config) ──
if [ ! -f /etc/nginx/sites-available/galacha-api ]; then
  cat > /etc/nginx/sites-available/galacha-api << 'NGCONF'
server {
    listen 80;
    server_name ${API_DOMAIN};

    location / {
        proxy_pass http://127.0.0.1:${API_PORT};
        proxy_http_version 1.1;
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \$scheme;
        proxy_set_header Upgrade \$http_upgrade;
        proxy_set_header Connection "upgrade";
        client_max_body_size 50M;
    }
}
NGCONF

  ln -sf /etc/nginx/sites-available/galacha-api /etc/nginx/sites-enabled/
  rm -f /etc/nginx/sites-enabled/default
  nginx -t && systemctl reload nginx

  # Get SSL certificate
  certbot --nginx -d ${API_DOMAIN} --non-interactive --agree-tos --redirect -m admin@galacha.me
fi

# ── Binary swap + restart ──
cd ${REMOTE_API}
chmod +x ${BINARY_NAME}.new
systemctl stop ${API_SERVICE} || true
sleep 1
mv ${BINARY_NAME}.new ${BINARY_NAME}
systemctl start ${API_SERVICE}

sleep 2
if systemctl is-active --quiet ${API_SERVICE}; then
  echo "[DEPLOY] Backend is running"
else
  echo "[ERROR] Backend failed to start!"
  journalctl -u ${API_SERVICE} --no-pager -n 20
  exit 1
fi
EOF

  log "Backend deployed to https://$API_DOMAIN"
}

# ============================================================
# SDK CDN
# ============================================================
deploy_sdk() {
  step "SDK: Build"

  log "Building SDK..."
  cd "$PROJECT_DIR"
  pnpm --filter @galacha/sdk run build

  SDK_DIST="$PROJECT_DIR/packages/sdk/dist"
  [ -d "$SDK_DIST" ] || fail "SDK dist not found at $SDK_DIST"

  step "SDK: Upload & Deploy"

  # Files served at /sdk/latest/galacha.umd.js
  $SSH_CMD "mkdir -p $REMOTE_SDK/sdk/latest"
  $SCP_CMD "$SDK_DIST/galacha.umd.js" "$SSH_USER@$SERVER:$REMOTE_SDK/sdk/latest/"
  $SCP_CMD "$SDK_DIST/galacha.esm.js" "$SSH_USER@$SERVER:$REMOTE_SDK/sdk/latest/"

  # Upload source maps if they exist
  for f in "$SDK_DIST"/*.map; do
    [ -f "$f" ] && $SCP_CMD "$f" "$SSH_USER@$SERVER:$REMOTE_SDK/sdk/latest/" || true
  done

  $SSH_CMD bash -s << EOF
set -e

# ── Install Nginx if missing ──
if ! command -v nginx &>/dev/null; then
  echo "[DEPLOY] Installing Nginx and Certbot..."
  apt-get update
  apt-get install -y nginx certbot python3-certbot-nginx
fi

# ── Nginx CDN static server (first-time only — don't overwrite certbot SSL config) ──
if [ ! -f /etc/nginx/sites-available/galacha-cdn ]; then
  cat > /etc/nginx/sites-available/galacha-cdn << 'NGCONF'
server {
    listen 80;
    server_name ${SDK_DOMAIN};

    root ${REMOTE_SDK};

    # CORS — allow any site to load the SDK
    add_header Access-Control-Allow-Origin "*" always;
    add_header Access-Control-Allow-Methods "GET, OPTIONS" always;
    add_header Cache-Control "public, max-age=3600";

    # Gzip JS files
    gzip on;
    gzip_types application/javascript text/javascript;
    gzip_min_length 1000;

    location / {
        try_files \$uri =404;
    }
}
NGCONF

  ln -sf /etc/nginx/sites-available/galacha-cdn /etc/nginx/sites-enabled/
  nginx -t && systemctl reload nginx

  # Get SSL certificate
  certbot --nginx -d ${SDK_DOMAIN} --non-interactive --agree-tos --redirect -m admin@galacha.me
fi

echo "[DEPLOY] SDK CDN is live"
EOF

  log "SDK deployed to https://$SDK_DOMAIN/sdk/latest/galacha.umd.js"
}

# ============================================================
# Main
# ============================================================

case "$TARGET" in
  all)
    deploy_backend
    deploy_sdk
    ;;
  backend)
    deploy_backend
    ;;
  sdk)
    deploy_sdk
    ;;
  *)
    fail "Unknown target: $TARGET. Use: all, backend, sdk"
    ;;
esac

echo ""
echo -e "${GREEN}━━━ Deploy Complete ━━━${NC}"
echo ""
echo "  API:  https://$API_DOMAIN"
echo "  SDK:  https://$SDK_DOMAIN/sdk/latest/galacha.umd.js"
echo ""
echo "  Logs: journalctl -u $API_SERVICE -f"
echo ""
echo "  SDK snippet for websites:"
echo '    <script src="https://'"$SDK_DOMAIN"'/sdk/latest/galacha.umd.js"></script>'
echo "    <script>"
echo "      Galacha.init({ projectKey: 'YOUR_KEY' });"
echo "    </script>"
