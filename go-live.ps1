# Sets up the live pilot: .env, Docker, Tailscale Funnel, Netlify redirect and n8n Cloud workflow copies.
# Run:  powershell -ExecutionPolicy Bypass -File .\go-live.ps1
$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot
$site   = "https://healthcare-assistant-2026.netlify.app"
$n8n    = "https://ratulaibatch1.app.n8n.cloud"
$sender = "ratulaibatch03@gmail.com"

function Save($path, $text) { [IO.File]::WriteAllText((Join-Path $PSScriptRoot $path), $text) }
function Check($what) { if ($LASTEXITCODE -ne 0) { throw "$what failed. Read the message above." } }

# 1. Tools
docker info | Out-Null; Check "Docker (start Docker Desktop first)"
$ts = "C:\Program Files\Tailscale\tailscale.exe"
if (-not (Test-Path $ts)) {
  winget install --id Tailscale.Tailscale
  Write-Host "Sign in to Tailscale, then run this script again."; exit
}

# 2. Production .env (the local trial file is kept as .env.local)
if ((Test-Path .env) -and (Select-String -Path .env -Pattern '^APP_ENV=demo' -Quiet)) {
  if (Test-Path .env.local) { throw ".env.local already exists. Move it somewhere safe first." }
  docker compose -f docker-compose.yml -f docker-compose.local.yml down; Check "Stopping the local trial"
  Rename-Item .env .env.local
}
if (-not (Test-Path .env)) { python scripts/setup.py production; Check "Creating .env" }

$script:envText = [IO.File]::ReadAllText((Join-Path $PSScriptRoot ".env"))
function Get-Env($key) { [regex]::Match($script:envText, "(?m)^$key=([^\r\n]*)").Groups[1].Value }
function Set-Env($key, $value) {
  $line = "$key=$value"
  if ($script:envText -match "(?m)^$key=") {
    $script:envText = [regex]::Replace($script:envText, "(?m)^$key=[^\r\n]*", $line.Replace('$', '$$'))
  } else { $script:envText += "`n$line`n" }
}
function Ask($key, $label, [switch]$secret) {
  $old = Get-Env $key
  if ($old -and $old -notmatch "CHANGE_ME") { return }
  if ($secret) {
    $s = Read-Host $label -AsSecureString
    $v = (New-Object Net.NetworkCredential("", $s)).Password
  } else { $v = Read-Host $label }
  if (-not $v) { throw "$key cannot be empty. Run the script again." }
  Set-Env $key $v.Trim()
}

Ask "SUPABASE_URL" "Supabase project URL"
Ask "SUPABASE_PUBLISHABLE_KEY" "Supabase publishable key"
Ask "SUPABASE_SECRET_KEY" "Supabase secret key" -secret
Ask "DATABASE_URL" "Session pooler database URL, with password, ending ?sslmode=require" -secret
Ask "SMTP_PASSWORD" "Gmail app password" -secret
Set-Env "SMTP_PASSWORD" ((Get-Env "SMTP_PASSWORD") -replace " ", "")

$fixed = @{
  PUBLIC_URL = $site; SITE_ADDRESS = ":80"; N8N_HOST = "localhost"; N8N_EDITOR_BASE_URL = "https://localhost"
  N8N_WEBHOOK_URL = "$n8n/webhook/hms/deliver-notification"
  SMTP_HOST = "smtp.gmail.com"; SMTP_PORT = "587"; SMTP_USER = $sender; SMTP_FROM = $sender
}
foreach ($k in $fixed.Keys) { Set-Env $k $fixed[$k] }
Save ".env" $script:envText

# 3. Start (local n8n stays off)
docker compose -p hms-online up -d --build; Check "Starting the system"
docker compose -p hms-online restart proxy; Check "Restarting the web proxy"

# 4. Fixed public address
& $ts funnel --bg 80; Check "Tailscale Funnel"
$name = (& $ts status --json | ConvertFrom-Json).Self.DNSName.TrimEnd(".")
$api = "https://$name"

# 5. Netlify folder and n8n Cloud copies
Save "netlify-live\_redirects" "/*  $api/:splat  200!`n"
New-Item -ItemType Directory -Force n8n-cloud | Out-Null
Get-ChildItem n8n\cloud\*.json | ForEach-Object {
  $t = [IO.File]::ReadAllText($_.FullName).Replace("__API__", $api).Replace("__FROM__", $sender)
  Save "n8n-cloud\$($_.Name)" $t
}

Set-Clipboard (Get-Env "N8N_SHARED_SECRET")
Write-Host ""
Write-Host "API address: $api"
try { Invoke-RestMethod "$api/api/public/health" | Out-Null; Write-Host "Health check: OK" }
catch { Write-Host "Health check not answering yet. Wait a few minutes and open $api/api/public/health" }
Write-Host "N8N_SHARED_SECRET is copied to your clipboard. Paste it into the n8n Header Auth credential."
Write-Host "Next: drag netlify-live into Netlify, and import the files in n8n-cloud into n8n."
