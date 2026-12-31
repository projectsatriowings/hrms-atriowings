# Hostinger VPS Deployment Guide — `hrms.atriowings.in`

- **Domain:** `https://hrms.atriowings.in`
- **Web (`@hrms/web`):** `127.0.0.1:5032`
- **API (`@hrms/api`):** `127.0.0.1:5033`
- **Reverse Proxy:** Nginx on ports `80` / `443` with Let's Encrypt SSL (`deploy/nginx.conf`)
- **Process Manager:** PM2 (`ecosystem.config.cjs`)

---

## 1. DNS & Firewall

1. Point an `A` record for `hrms.atriowings.in` to your Hostinger VPS public IP.
2. On the VPS:
   ```bash
   sudo ss -tuln | grep -E ':(5032|5033)\b' || echo "5032 and 5033 are free"
   sudo ufw allow OpenSSH
   sudo ufw allow 'Nginx Full'
   sudo ufw enable
   ```

## 2. Install Prerequisites (Ubuntu / Debian)

```bash
sudo apt update && sudo apt install -y curl git nginx certbot python3-certbot-nginx postgresql postgresql-contrib
curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
sudo apt install -y nodejs
sudo npm install -g pm2
```

## 3. Create PostgreSQL Database

```bash
sudo -u postgres psql -c "CREATE USER attenza WITH PASSWORD 'REPLACE_WITH_STRONG_PASSWORD';"
sudo -u postgres psql -c "CREATE DATABASE attenza OWNER attenza;"
```

## 4. Clone Repository & Prepare Directories

```bash
sudo mkdir -p /var/www/attenza /var/lib/attenza/uploads /var/backups/attenza
sudo chown -R $USER:$USER /var/www/attenza /var/lib/attenza /var/backups/attenza
git clone <YOUR_GIT_REPO_URL> /var/www/attenza
cd /var/www/attenza
```

## 5. Create `apps/api/.env`

Generate two 64-hex-char secrets:
```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

Create `/var/www/attenza/apps/api/.env`:
```env
NODE_ENV="production"
PORT="5033"
DATABASE_URL="postgresql://attenza:REPLACE_WITH_STRONG_PASSWORD@127.0.0.1:5432/attenza?schema=public"
FRONTEND_URL="https://hrms.atriowings.in"
COOKIE_SECURE="true"
UPLOAD_DIR="/var/lib/attenza/uploads"
JWT_ACCESS_SECRET="<64-hex-char-secret-1>"
BANK_ENCRYPTION_KEY="<64-hex-char-secret-2>"
JWT_ACCESS_TTL="900"
JWT_REFRESH_TTL="2592000"
# Optional SMTP for password reset / notifications:
# SMTP_HOST=""
# SMTP_PORT="587"
# SMTP_USER=""
# SMTP_PASS=""
# SMTP_FROM=""
```

> Back up `BANK_ENCRYPTION_KEY` in a separate secret store. Losing it makes stored bank details unrecoverable.

## 6. Run the Automated Deploy Script

```bash
cd /var/www/attenza
chmod +x scripts/deploy-vps.sh scripts/backup.sh
./scripts/deploy-vps.sh
```

Enable PM2 on system boot (run the `sudo` command printed by `pm2 startup`):
```bash
pm2 startup
```

*(Optional, initial demo data only)*:
```bash
npm run seed -w @hrms/api
```
*(Immediately rotate all demo passwords and replace placeholder data if used.)*

## 7. Enable Nginx & HTTPS (`hrms.atriowings.in`)

```bash
sudo cp /var/www/attenza/deploy/nginx.conf /etc/nginx/sites-available/attenza
sudo ln -sf /etc/nginx/sites-available/attenza /etc/nginx/sites-enabled/attenza
sudo rm -f /etc/nginx/sites-enabled/default
sudo nginx -t && sudo systemctl reload nginx
sudo certbot --nginx -d hrms.atriowings.in
```

Verify:
```bash
curl -s https://hrms.atriowings.in/api/v1/health
```

## 8. Nightly Database Backups

Add via `crontab -e`:
```cron
0 3 * * * DATABASE_URL="postgresql://attenza:REPLACE_WITH_STRONG_PASSWORD@127.0.0.1:5432/attenza" BACKUP_DIR=/var/backups/attenza BACKUP_KEEP_DAYS=30 /var/www/attenza/scripts/backup.sh >> /var/log/attenza-backup.log 2>&1
```

## 9. Future Updates

```bash
cd /var/www/attenza
BRANCH=main ./scripts/deploy-vps.sh
```
