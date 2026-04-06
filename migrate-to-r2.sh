#!/bin/bash
set -e

# Migrate local storage to Cloudflare R2
# Run this on the server BEFORE switching to R2 storage

R2_ACCOUNT_ID="a058c1ba1966310d5a1ef844f9633d5d"
R2_ACCESS_KEY_ID="c5829dc4f2d8d7665d1d5d5fbd11d33d"
R2_SECRET_ACCESS_KEY="81cc2971ba94fcd564a63ea9f4c74a9a7317091382b5ae8dc679bd080c1eb4de"
R2_BUCKET="galacha-logs"
R2_ENDPOINT="https://${R2_ACCOUNT_ID}.r2.cloudflarestorage.com"

STORAGE_PATH="/opt/galacha-api/storage"

echo "=== Galacha Storage Migration to R2 ==="
echo ""

# Install rclone if not present
if ! command -v rclone &> /dev/null; then
    echo "[1/4] Installing rclone..."
    curl -s https://rclone.org/install.sh | bash
else
    echo "[1/4] rclone already installed"
fi

# Configure rclone for R2
echo "[2/4] Configuring rclone for Cloudflare R2..."
mkdir -p ~/.config/rclone
cat > ~/.config/rclone/rclone.conf << EOF
[r2]
type = s3
provider = Cloudflare
access_key_id = ${R2_ACCESS_KEY_ID}
secret_access_key = ${R2_SECRET_ACCESS_KEY}
endpoint = ${R2_ENDPOINT}
acl = private
EOF

# Check connection
echo "[3/4] Testing R2 connection..."
if rclone lsd r2:${R2_BUCKET} 2>/dev/null; then
    echo "    ✓ Connected to R2 bucket: ${R2_BUCKET}"
else
    echo "    Creating bucket..."
    rclone mkdir r2:${R2_BUCKET}
fi

# Count files to migrate
FILE_COUNT=$(find ${STORAGE_PATH} -type f | wc -l)
TOTAL_SIZE=$(du -sh ${STORAGE_PATH} | cut -f1)
echo ""
echo "Found ${FILE_COUNT} files (${TOTAL_SIZE}) to migrate"
echo ""

# Sync with progress
echo "[4/4] Syncing to R2 (this may take a while)..."
rclone sync ${STORAGE_PATH}/ r2:${R2_BUCKET}/ \
    --progress \
    --transfers 16 \
    --checkers 8 \
    --fast-list \
    --s3-upload-concurrency 4

echo ""
echo "=== Migration Complete ==="
echo ""
echo "Verify with: rclone ls r2:${R2_BUCKET} | wc -l"
echo ""
echo "Now you can deploy with R2 enabled."
