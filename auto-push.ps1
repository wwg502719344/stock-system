$ErrorActionPreference = "Continue"
Set-Location "D:\stock"

$timestamp = Get-Date -Format "yyyy-MM-dd HH:mm:ss"

Write-Host "========== Git Auto Push - $timestamp =========="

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
