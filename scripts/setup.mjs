import fs from 'node:fs';
import crypto from 'node:crypto';
if(fs.existsSync('.env')) {
  console.log('Using the existing .env. Open http://localhost:8080 after startup.');
} else {
  const password=crypto.randomBytes(18).toString('base64url');
  const database=crypto.randomBytes(24).toString('hex');
  const webhookSecret=crypto.randomBytes(24).toString('hex');
  fs.writeFileSync('.env',`DB_PASSWORD=${database}\nOWNER_EMAIL=owner@example.com\nOWNER_NAME=Store Owner\nOWNER_PASSWORD=${password}\nVITE_API_URL=/api\nCORS_ORIGINS=http://localhost:8080\nN8N_WEBHOOK_URL=\nN8N_WEBHOOK_SECRET=${webhookSecret}\n`,{mode:0o600});
  console.log('Created .env with unique passwords.');
  console.log('Owner email: owner@example.com');
  console.log('Owner password: '+password);
  console.log('Open http://localhost:8080 after startup. Keep this password private.');
}
