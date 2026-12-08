# Runs wrangler for one package with this project's own Cloudflare login (kept in .wrangler-home/, gitignored),
# so it never uses a global wrangler login for another account.
# Usage (from the repo root):  .\wr.ps1 <package dir> <wrangler args>
#   .\wr.ps1 worker whoami
#   .\wr.ps1 worker secret put AUTH_TOKEN                 (prompts for the value)
#   $value | .\wr.ps1 worker secret put AUTH_TOKEN        (piped value is forwarded to wrangler's stdin)
#   .\wr.ps1 tools/gate-sim deploy --var GATE_TZ:Asia/Dhaka
[CmdletBinding(PositionalBinding = $false)]
param(
  [Parameter(Mandatory = $true, Position = 0)][string]$Dir,
  [Parameter(ValueFromPipeline = $true)][string]$Stdin,
  [Parameter(ValueFromRemainingArguments = $true)]$Rest
)
begin { $piped = [System.Collections.Generic.List[string]]::new() }
process { if ($PSBoundParameters.ContainsKey('Stdin')) { $piped.Add($Stdin) } }
end {
  $env:XDG_CONFIG_HOME = Join-Path $PSScriptRoot ".wrangler-home"
  Push-Location (Join-Path $PSScriptRoot $Dir)
  try {
    if ($piped.Count -gt 0) { ($piped -join "`n") | npx wrangler @Rest }
    else { npx wrangler @Rest }
  } finally { Pop-Location }
}
