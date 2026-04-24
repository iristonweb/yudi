param(
  [Parameter(Mandatory = $true)]
  [string]$ApiBaseUrl,
  [Parameter(Mandatory = $true)]
  [string]$Token,
  [int]$PayoutId = 1,
  [int]$ReviewId = 1,
  [int]$FlagId = 1,
  [int]$TicketId = 1,
  [int]$TradeId = 1
)

$headers = @{
  Authorization = "Bearer $Token"
  "Content-Type" = "application/json"
}

Write-Host "== Admin dashboard =="
Invoke-RestMethod -Method Get -Uri "$ApiBaseUrl/api/v1/admin/dashboard" -Headers $headers

Write-Host "== Ops metrics =="
Invoke-RestMethod -Method Get -Uri "$ApiBaseUrl/api/v1/ops/metrics" -Headers $headers

Write-Host "== Admin queue =="
Invoke-RestMethod -Method Get -Uri "$ApiBaseUrl/api/v1/admin/queue" -Headers $headers

Write-Host "== Open risk flags =="
Invoke-RestMethod -Method Get -Uri "$ApiBaseUrl/api/v1/admin/risk-flags" -Headers $headers

Write-Host "== Run executor =="
$executorBody = @{ limit = 50 } | ConvertTo-Json
Invoke-RestMethod -Method Post -Uri "$ApiBaseUrl/api/v1/admin/executor/run" -Headers $headers -Body $executorBody

Write-Host "== Complete trade =="
Invoke-RestMethod -Method Post -Uri "$ApiBaseUrl/api/v1/admin/trades/$TradeId/complete" -Headers $headers

Write-Host "== Payout decision (approve) =="
$payoutApproveBody = @{
  action = "approve"
  note = "KYC verified, velocity checks passed."
} | ConvertTo-Json
Invoke-RestMethod -Method Post -Uri "$ApiBaseUrl/api/v1/admin/payouts/$PayoutId/decision" -Headers $headers -Body $payoutApproveBody

Write-Host "== Payout decision (reject) =="
$payoutRejectBody = @{
  action = "reject"
  note = "High-risk payout pattern. Manual review required."
} | ConvertTo-Json
Invoke-RestMethod -Method Post -Uri "$ApiBaseUrl/api/v1/admin/payouts/$PayoutId/decision" -Headers $headers -Body $payoutRejectBody

Write-Host "== KYC decision (approve) =="
$kycApproveBody = @{
  action = "approve"
  note = "Document validated against profile data."
} | ConvertTo-Json
Invoke-RestMethod -Method Post -Uri "$ApiBaseUrl/api/v1/admin/kyc/$ReviewId/decision" -Headers $headers -Body $kycApproveBody

Write-Host "== KYC decision (reject) =="
$kycRejectBody = @{
  action = "reject"
  note = "Document mismatch with profile data."
} | ConvertTo-Json
Invoke-RestMethod -Method Post -Uri "$ApiBaseUrl/api/v1/admin/kyc/$ReviewId/decision" -Headers $headers -Body $kycRejectBody

Write-Host "== Resolve risk flag =="
$riskBody = @{ note = "False positive confirmed by inventory history." } | ConvertTo-Json
Invoke-RestMethod -Method Post -Uri "$ApiBaseUrl/api/v1/admin/risk-flags/$FlagId/resolve" -Headers $headers -Body $riskBody

Write-Host "== Assign support ticket =="
$ticketBody = @{ assignee = "support-operator-eu" } | ConvertTo-Json
Invoke-RestMethod -Method Post -Uri "$ApiBaseUrl/api/v1/admin/support/$TicketId/assign" -Headers $headers -Body $ticketBody

Write-Host "== Catalog sync =="
$catalogBody = @{
  query = ""
  count = 100
  maxPages = 200
} | ConvertTo-Json
Invoke-RestMethod -Method Post -Uri "$ApiBaseUrl/api/v1/admin/catalog/sync" -Headers $headers -Body $catalogBody
