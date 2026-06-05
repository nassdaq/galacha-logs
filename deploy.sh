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
REMOTE_RENDERER="/opt/galacha-renderer"
RENDERER_SERVICE="galacha-renderer"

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
  step "Backend: Build on Server"

  # Sync source code to server
  log "Syncing source code to server..."
  rsync -avz --delete \
    --exclude 'target' \
    --exclude '.git' \
    --exclude 'node_modules' \
    --exclude 'packages/*/dist' \
    --exclude 'packages' \
    -e "ssh -i $SSH_KEY -o StrictHostKeyChecking=accept-new" \
    "$PROJECT_DIR/" "$SSH_USER@$SERVER:/opt/galacha-build/"

  # Build on server
  log "Building release binary on server..."
  $SSH_CMD bash -s << 'BUILDEOF'
set -e
cd /opt/galacha-build

# Install Rust if not present
if ! command -v cargo &>/dev/null; then
  echo "[DEPLOY] Installing Rust..."
  curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh -s -- -y
fi
source $HOME/.cargo/env

# Install build deps if needed
if ! command -v pkg-config &>/dev/null; then
  apt-get update && apt-get install -y build-essential pkg-config libssl-dev
fi

cargo build --release -p galacha-api
BUILDEOF

  step "Backend: Deploy"

  # Copy binary and config from build dir to deploy dir
  $SSH_CMD bash -s << 'DEPLOYEOF'
set -e
mkdir -p /opt/galacha-api/storage /opt/galacha-api/migrations
cp /opt/galacha-build/target/release/galacha-api /opt/galacha-api/galacha-api.new
# Only seed .env on first deploy; never overwrite live secrets.
[ -f /opt/galacha-api/.env ] || cp /opt/galacha-build/.env /opt/galacha-api/.env
cp /opt/galacha-build/migrations/*.sql /opt/galacha-api/migrations/
echo "[DEPLOY] Binary size: $(du -h /opt/galacha-api/galacha-api.new | cut -f1)"
DEPLOYEOF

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
# RENDERER (HLS background renderer)
# ============================================================
deploy_renderer() {
  step "Renderer: Sync source"

  rsync -avz --delete \
    --exclude 'node_modules' \
    --exclude 'dist' \
    -e "ssh -i $SSH_KEY -o StrictHostKeyChecking=accept-new" \
    "$PROJECT_DIR/services/renderer/" "$SSH_USER@$SERVER:${REMOTE_RENDERER}/"

  step "Renderer: Install deps + build"

  $SSH_CMD bash -s << RENDEREOF
set -e
cd ${REMOTE_RENDERER}

# Node 20+ via NodeSource if missing
if ! command -v node &>/dev/null || [ "\$(node -v | cut -d. -f1 | tr -d v)" -lt "20" ]; then
  echo "[DEPLOY] Installing Node.js 20..."
  curl -fsSL https://deb.nodesource.com/setup_20.x | bash -
  apt-get install -y nodejs
fi

# ffmpeg
if ! command -v ffmpeg &>/dev/null; then
  apt-get install -y ffmpeg
fi

# npm install + Playwright Chromium + deps (skip if Chromium browser already present)
npm install --omit=dev=false --no-audit --no-fund
npx playwright install --with-deps chromium

# Build TS
./node_modules/.bin/tsc -p .

# Ensure work dir exists
mkdir -p /var/lib/galacha-renderer
RENDEREOF

  step "Renderer: systemd + start"

  $SSH_CMD bash -s << UNITEOF
set -e

# Generate or reuse a single RENDERER_TOKEN, shared between api and renderer.
TOKEN=""
if [ -f ${REMOTE_RENDERER}/.env ]; then
  TOKEN=\$(grep '^RENDERER_TOKEN=' ${REMOTE_RENDERER}/.env | cut -d= -f2-)
fi
if [ -z "\$TOKEN" ] && [ -f ${REMOTE_API}/.env ]; then
  TOKEN=\$(grep '^RENDERER_TOKEN=' ${REMOTE_API}/.env | cut -d= -f2-)
fi
if [ -z "\$TOKEN" ]; then
  TOKEN=\$(openssl rand -hex 32)
fi

# Pull R2 creds from the api .env so the renderer can read sessions stamped
# on R2 too. Empty if R2 isn't configured.
R2_ID=\$(grep '^R2_ACCOUNT_ID=' ${REMOTE_API}/.env | cut -d= -f2- || true)
R2_AK=\$(grep '^R2_ACCESS_KEY_ID=' ${REMOTE_API}/.env | cut -d= -f2- || true)
R2_SK=\$(grep '^R2_SECRET_ACCESS_KEY=' ${REMOTE_API}/.env | cut -d= -f2- || true)
R2_BK=\$(grep '^R2_BUCKET=' ${REMOTE_API}/.env | cut -d= -f2- || true)

# Write renderer .env from template.
cat > ${REMOTE_RENDERER}/.env << ENVEOF
API_BASE_URL=http://127.0.0.1:${API_PORT}
RENDERER_TOKEN=\$TOKEN
S3_ENDPOINT=https://s3.galacha.me
S3_REGION=us-east-1
S3_ACCESS_KEY=galacha-api-svc
S3_SECRET_KEY=gc8zQx7wZ9pN5tM3vR1sK4eH6bY2jL0dA
S3_BUCKET=galacha-logs
R2_ACCOUNT_ID=\$R2_ID
R2_ACCESS_KEY_ID=\$R2_AK
R2_SECRET_ACCESS_KEY=\$R2_SK
R2_BUCKET=\$R2_BK
POLL_INTERVAL_MS=15000
MAX_CONCURRENT=1
TARGET_FPS=15
HLS_SEGMENT_SEC=4
CRF=28
PRESET=veryfast
WORK_DIR=/var/lib/galacha-renderer
OUTPUT_BACKEND=r2
ENVEOF

# Make sure the api writes its replay-asset reads to the same backend.
if [ -f ${REMOTE_API}/.env ]; then
  if grep -q '^REPLAY_OUTPUT_BACKEND=' ${REMOTE_API}/.env; then
    sed -i "s|^REPLAY_OUTPUT_BACKEND=.*|REPLAY_OUTPUT_BACKEND=r2|" ${REMOTE_API}/.env
  else
    echo "REPLAY_OUTPUT_BACKEND=r2" >> ${REMOTE_API}/.env
  fi
fi

# Make sure the api accepts the same token.
if [ -f ${REMOTE_API}/.env ]; then
  if grep -q '^RENDERER_TOKEN=' ${REMOTE_API}/.env; then
    sed -i "s|^RENDERER_TOKEN=.*|RENDERER_TOKEN=\$TOKEN|" ${REMOTE_API}/.env
  else
    echo "RENDERER_TOKEN=\$TOKEN" >> ${REMOTE_API}/.env
  fi
  systemctl restart ${API_SERVICE} || true
fi

cat > /etc/systemd/system/${RENDERER_SERVICE}.service << 'UNIT'
[Unit]
Description=Galacha replay renderer
After=network.target ${API_SERVICE}.service

[Service]
Type=simple
User=root
WorkingDirectory=${REMOTE_RENDERER}
EnvironmentFile=${REMOTE_RENDERER}/.env
ExecStart=/usr/bin/node ${REMOTE_RENDERER}/dist/index.js
Restart=on-failure
RestartSec=10
# Keep render storms from saturating the API host.
CPUQuota=150%
MemoryMax=1500M
StandardOutput=journal
StandardError=journal

[Install]
WantedBy=multi-user.target
UNIT

systemctl daemon-reload
systemctl enable ${RENDERER_SERVICE}
systemctl restart ${RENDERER_SERVICE}
sleep 2
systemctl is-active --quiet ${RENDERER_SERVICE} && echo "[DEPLOY] Renderer running" || (journalctl -u ${RENDERER_SERVICE} -n 30 --no-pager; exit 1)
UNITEOF

  log "Renderer deployed (service: ${RENDERER_SERVICE})"
}

# ============================================================
# Main
# ============================================================

case "$TARGET" in
  all)
    deploy_backend
    deploy_sdk
    deploy_renderer
    ;;
  backend)
    deploy_backend
    ;;
  sdk)
    deploy_sdk
    ;;
  renderer)
    deploy_renderer
    ;;
  *)
    fail "Unknown target: $TARGET. Use: all, backend, sdk, renderer"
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
