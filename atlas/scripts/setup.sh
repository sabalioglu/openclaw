#!/bin/bash
set -euo pipefail

echo "=================================="
echo "  ATLAS Setup Script"
echo "  Autonomous Task & Launch Agent"
echo "=================================="

# Colors
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m'

log() { echo -e "${GREEN}[ATLAS]${NC} $1"; }
warn() { echo -e "${YELLOW}[WARN]${NC} $1"; }
error() { echo -e "${RED}[ERROR]${NC} $1"; }

# Check if running as root
if [ "$EUID" -ne 0 ]; then
  error "Please run as root: sudo bash scripts/setup.sh"
  exit 1
fi

# Detect OS
if [ -f /etc/os-release ]; then
  . /etc/os-release
  OS=$ID
else
  error "Cannot detect OS"
  exit 1
fi

log "Detected OS: $OS"

# Install Docker if not present
if ! command -v docker &>/dev/null; then
  log "Installing Docker..."
  curl -fsSL https://get.docker.com | sh
  systemctl enable docker
  systemctl start docker
  log "Docker installed"
else
  log "Docker already installed"
fi

# Install Docker Compose plugin if not present
if ! docker compose version &>/dev/null; then
  log "Installing Docker Compose..."
  apt-get update && apt-get install -y docker-compose-plugin
  log "Docker Compose installed"
else
  log "Docker Compose already installed"
fi

# Install Node.js 22 if not present
if ! command -v node &>/dev/null || [ "$(node -v | cut -d. -f1 | tr -d v)" -lt 22 ]; then
  log "Installing Node.js 22..."
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
  apt-get install -y nodejs
  log "Node.js $(node -v) installed"
else
  log "Node.js $(node -v) already installed"
fi

# Install git if not present
if ! command -v git &>/dev/null; then
  apt-get install -y git
fi

# Create data directories
mkdir -p /data/atlas/{workspaces,whatsapp-auth,logs}
log "Data directories created"

# Setup .env if not exists
if [ ! -f .env ]; then
  cp .env.example .env
  warn "Created .env from template - PLEASE EDIT IT with your API keys!"
  warn "Run: nano .env"
else
  log ".env already exists"
fi

# Build and start services
log "Building Docker images..."
docker compose build

log "Starting services..."
docker compose up -d

# Wait for services to be ready
log "Waiting for services to start..."
sleep 10

# Check service health
log "Checking service health..."
if curl -s http://localhost:4000/health | grep -q "ok"; then
  log "Orchestrator: OK"
else
  warn "Orchestrator: Not ready yet (may need API keys configured)"
fi

if docker compose exec -T redis redis-cli ping | grep -q "PONG"; then
  log "Redis: OK"
else
  warn "Redis: Not ready"
fi

if docker compose exec -T postgres pg_isready | grep -q "accepting"; then
  log "Postgres: OK"
else
  warn "Postgres: Not ready"
fi

if curl -s http://localhost:3002/health | grep -q "ok"; then
  log "Scrapling: OK"
else
  warn "Scrapling: Not ready yet (building Chromium takes a while)"
fi

if curl -s http://localhost:3001/health | grep -q "ok"; then
  log "Playwright: OK"
else
  warn "Playwright: Not ready yet"
fi

echo ""
echo "=================================="
echo "  ATLAS Setup Complete!"
echo "=================================="
echo ""
echo "Next steps:"
echo "  1. Edit .env with your API keys: nano .env"
echo "  2. Restart: docker compose restart"
echo "  3. Dashboard: http://$(hostname -I | awk '{print $1}'):3000"
echo "  4. API: http://$(hostname -I | awk '{print $1}'):4000"
echo ""
echo "Useful commands:"
echo "  docker compose logs -f orchestrator  # View orchestrator logs"
echo "  docker compose logs -f               # View all logs"
echo "  docker compose restart               # Restart all services"
echo "  docker compose down                  # Stop all services"
echo ""
