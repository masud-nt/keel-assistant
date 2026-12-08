# Runs wrangler for one package with this project's own Cloudflare login (kept in .wrangler-home/, gitignored),
# so it never uses a global wrangler login for another account.
# Usage (from the repo root):  .\wr.ps1 <package dir> <wrangler args>
#   .\wr.ps1 worker whoami
#   .\wr.ps1 worker secret put AUTH_TOKEN
#   .\wr.ps1 tools/gate-sim deploy
param([Parameter(Mandatory = $true)][string]$Dir, [Parameter(ValueFromRemainingArguments = $true)]$Rest)
$env:XDG_CONFIG_HOME = Join-Path $PSScriptRoot ".wrangler-home"
Push-Location (Join-Path $PSScriptRoot $Dir)
try { npx wrangler @Rest } finally { Pop-Location }
