$ErrorActionPreference = "Continue"
Set-Location "D:\stock"

$now = Get-Date
$timestamp = $now.ToString("yyyy-MM-dd HH:mm:ss")
$dateStr = $now.ToString("yyyy-MM-dd")

Write-Host "========== Git Auto Push - $timestamp =========="

# ---------- Check: workday only (skip weekends + holidays, respect 调休) ----------
$yyyymmdd = $now.ToString("yyyyMMdd")
$isWorkday = $false
$apiOk = $false
try {
    $resp = Invoke-RestMethod -Uri "https://api.apihubs.cn/holiday/get?date=$yyyymmdd" -TimeoutSec 5
    if ($resp.code -eq 0 -and $resp.data.list -and $resp.data.list.Count -gt 0) {
        $apiOk = $true
        # workday: 1=workday, 2=restday (includes weekend + statutory holiday)
        if ($resp.data.list[0].workday -eq 1) {
            $isWorkday = $true
            Write-Host "[OK] workday (api), proceed"
        } else {
            Write-Host "[SKIP] restday (api: workday=$($resp.data.list[0].workday)), no execution"
        }
    } else {
        Write-Host "[WARN] API returned code=$($resp.code), fallback to weekend check"
    }
} catch {
    Write-Host "[WARN] Holiday API failed, fallback to weekend check"
}

if (-not $apiOk) {
    # Fallback: pure weekend check (won't catch statutory holidays but better than nothing)
    $dayOfWeek = $now.DayOfWeek
    if ($dayOfWeek -eq "Saturday" -or $dayOfWeek -eq "Sunday") {
        Write-Host "[SKIP] Weekend (fallback), no execution"
    } else {
        $isWorkday = $true
        Write-Host "[OK] weekday (fallback), proceed"
    }
}

if (-not $isWorkday) {
    Write-Host "========== Skipped =========="
    exit 0
}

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
