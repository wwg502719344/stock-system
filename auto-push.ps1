$ErrorActionPreference = "Continue"
Set-Location "D:\stock"

$now = Get-Date
$timestamp = $now.ToString("yyyy-MM-dd HH:mm:ss")
$dateStr = $now.ToString("yyyy-MM-dd")

Write-Host "========== Git Auto Push - $timestamp =========="

# ---------- Check: weekend or holiday? ----------
$dayOfWeek = $now.DayOfWeek
$isWeekend = ($dayOfWeek -eq "Saturday" -or $dayOfWeek -eq "Sunday")

# Query China holiday API (handles statutory holidays + 调休 make-up workdays)
$isHoliday = $false
try {
    $resp = Invoke-RestMethod -Uri "https://timor.tech/api/holiday/info/$dateStr" -TimeoutSec 5
    if ($resp.code -eq 0 -and $resp.holiday -and $resp.holiday.holiday -eq $true) {
        $isHoliday = $true
        Write-Host "[SKIP] Today is holiday: $($resp.holiday.name)"
    }
} catch {
    Write-Host "[WARN] Holiday API unavailable, fall back to weekend check only"
}

$skip = $false
if ($isWeekend -and -not $isHoliday) {
    Write-Host "[SKIP] Weekend, no execution"
    $skip = $true
}
if ($isHoliday) {
    Write-Host "[SKIP] Holiday, no execution"
    $skip = $true
}

if ($skip) {
    Write-Host "========== Skipped =========="
    exit 0
}

Write-Host "[OK] Today is a workday, proceed"

$hasUncommitted = git status --porcelain 2>&1
$stashed = $false
if ($hasUncommitted) {
    Write-Host "[0/5] git stash..."
    git stash push -m "auto-stash before pull - $timestamp" 2>&1 | Out-Host
    $stashed = $true
}

Write-Host "[1/5] git pull --rebase..."
git pull --rebase origin master 2>&1 | Out-Host

if ($stashed) {
    Write-Host "[2/5] git stash pop..."
    git stash pop 2>&1 | Out-Host
} else {
    Write-Host "[2/5] skip stash pop"
}

Write-Host "[3/5] git add -A..."
git add -A 2>&1 | Out-Host

$hasChanges = git diff --cached --name-only 2>&1
if ($hasChanges) {
    Write-Host "[4/5] git commit..."
    git commit -m "auto: $timestamp" 2>&1 | Out-Host
} else {
    Write-Host "[4/5] no changes to commit, skip"
}

Write-Host "[5/5] git push origin master..."
git push origin master 2>&1 | Out-Host

Write-Host "========== Done =========="
