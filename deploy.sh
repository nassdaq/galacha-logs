#!/usr/bin/env bash
set -euo pipefail

# === Configuration ===
SERVER="172.234.248.204"
SSH_KEY="$HOME/.ssh/id_rsa"
SSH_USER="root"
REMOTE_DIR="/opt/galacha-logs"
BINARY_NAME="galacha-api"
SERVICE_NAME="galacha-api"
DOMAIN="api.galacha.me"

# OrbStack Linux VM (amd64 Debian)
VM_NAME="builder"

SSH_CMD="ssh -i $SSH_KEY -o StrictHostKeyChecking=accept-new $SSH_USER@$SERVER"
SCP_CMD="scp -i $SSH_KEY -o StrictHostKeyChecking=accept-new"

# === Colors ===
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
RED='\033[0;31m'
NC='\033[0m'

log()  { echo -e "${GREEN}[DEPLOY]${NC} $1"; }
warn() { echo -e "${YELLOW}[WARN]${NC} $1"; }
fail() { echo -e "${RED}[ERROR]${NC} $1"; exit 1; }

# === Step 0: Ensure OrbStack Linux VM exists ===
if ! orbctl list 2>/dev/null | grep -q "$VM_NAME"; then
    log "Creating OrbStack amd64 Debian VM '$VM_NAME'..."
    orbctl create -a amd64 debian "$VM_NAME"

    log "Installing build dependencies..."
    orbctl run -m "$VM_NAME" -u root bash -c 'apt-get update && apt-get install -y build-essential pkg-config libssl-dev curl'

    log "Installing Rust toolchain..."
    orbctl run -m "$VM_NAME" bash -c 'curl --proto "=https" --tlsv1.2 -sSf https://sh.rustup.rs | sh -s -- -y'
fi

# === Step 1: Build inside OrbStack VM ===
log "Building release binary inside Linux VM..."

PROJECT_DIR="$(pwd)"

orbctl run -m "$VM_NAME" -p bash -c "
    source \$HOME/.cargo/env
    cd '$PROJECT_DIR'
    cargo build --release -p galacha-api
"

BINARY_PATH="target/release/$BINARY_NAME"

if [ ! -f "$BINARY_PATH" ]; then
    fail "Binary not found at $BINARY_PATH"
fi

# Verify it's a Linux x86_64 binary
FILE_TYPE=$(file "$BINARY_PATH")
if ! echo "$FILE_TYPE" | grep -q "ELF.*x86-64"; then
    fail "Binary is not a Linux x86_64 ELF: $FILE_TYPE"
fi

log "Binary size: $(du -h "$BINARY_PATH" | cut -f1)"
log "Confirmed Linux x86_64 ELF binary"

# === Step 2: Setup remote server (first-time) ===
log "Setting up remote directories..."
$SSH_CMD << 'SETUP'
mkdir -p /opt/galacha-logs/storage
mkdir -p /opt/galacha-logs/migrations
SETUP

# === Step 3: Upload binary, migrations, and GeoIP database ===
log "Uploading binary..."
$SCP_CMD "$BINARY_PATH" "$SSH_USER@$SERVER:$REMOTE_DIR/$BINARY_NAME.new"

log "Uploading .env..."
$SCP_CMD .env "$SSH_USER@$SERVER:$REMOTE_DIR/.env"

log "Uploading migrations..."
$SCP_CMD migrations/*.sql "$SSH_USER@$SERVER:$REMOTE_DIR/migrations/"

if [ -f "GeoLite2-City.mmdb" ]; then
    log "Uploading GeoIP database..."
    $SCP_CMD GeoLite2-City.mmdb "$SSH_USER@$SERVER:$REMOTE_DIR/GeoLite2-City.mmdb"
fi

# === Step 4: Create systemd service (if not exists) ===
log "Configuring systemd service..."
$SSH_CMD << 'SERVICE'
if [ ! -f /etc/systemd/system/galacha-api.service ]; then
    cat > /etc/systemd/system/galacha-api.service << 'EOF'
[Unit]
Description=Galacha Logs API
After=network.target

[Service]
Type=simple
User=root
WorkingDirectory=/opt/galacha-logs
ExecStart=/opt/galacha-logs/galacha-api
EnvironmentFile=/opt/galacha-logs/.env
Restart=on-failure
RestartSec=5
StandardOutput=journal
StandardError=journal

[Install]
WantedBy=multi-user.target
EOF
    systemctl daemon-reload
    systemctl enable galacha-api
    echo "[DEPLOY] Created systemd service"
fi
SERVICE

# === Step 5: Setup Nginx + SSL (first-time) ===
log "Configuring Nginx and SSL..."
$SSH_CMD << 'NGINX'
# Install nginx and certbot if not present
if ! command -v nginx &>/dev/null; then
    echo "[DEPLOY] Installing Nginx and Certbot..."
    apt-get update
    apt-get install -y nginx certbot python3-certbot-nginx
fi

# Create Nginx config if not exists
if [ ! -f /etc/nginx/sites-available/galacha-api ]; then
    cat > /etc/nginx/sites-available/galacha-api << 'EOF'
server {
    listen 80;
    server_name api.galacha.me;

    location / {
        proxy_pass http://127.0.0.1:3001;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";

        # Large body for session replay payloads
        client_max_body_size 50M;
    }
}
EOF

    # Enable site
    ln -sf /etc/nginx/sites-available/galacha-api /etc/nginx/sites-enabled/
    rm -f /etc/nginx/sites-enabled/default

    nginx -t && systemctl reload nginx
    echo "[DEPLOY] Nginx configured"

    # Get SSL certificate
    echo "[DEPLOY] Obtaining SSL certificate..."
    certbot --nginx -d api.galacha.me --non-interactive --agree-tos --redirect -m admin@galacha.me
    echo "[DEPLOY] SSL certificate installed"
else
    echo "[DEPLOY] Nginx already configured"
fi
NGINX

# === Step 6: Deploy with binary swap ===
log "Deploying new binary..."
$SSH_CMD << 'DEPLOY'
cd /opt/galacha-logs

chmod +x galacha-api.new
mv galacha-api.new galacha-api

systemctl restart galacha-api

sleep 2
if systemctl is-active --quiet galacha-api; then
    echo "[DEPLOY] Service is running"
    systemctl status galacha-api --no-pager -l
else
    echo "[ERROR] Service failed to start!"
    journalctl -u galacha-api --no-pager -n 20
    exit 1
fi
DEPLOY

log "Deploy complete!"
echo ""
echo "  Server:  $SERVER"
echo "  Domain:  https://$DOMAIN"
echo "  Service: systemctl status $SERVICE_NAME"
echo "  Logs:    journalctl -u $SERVICE_NAME -f"
