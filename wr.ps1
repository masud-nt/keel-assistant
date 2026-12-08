# Runs wrangler with this project's own Cloudflare login (kept in .wrangler-home/, gitignored),
# so it never uses a global wrangler login for another account.
# Usage (from the repo root):  .\wr.ps1 <wrangler args>   e.g.  .\wr.ps1 whoami
#                              .\wr.ps1 secret put AUTH_TOKEN --cwd worker
$env:XDG_CONFIG_HOME = Join-Path $PSScriptRoot ".wrangler-home"
npx wrangler @args
