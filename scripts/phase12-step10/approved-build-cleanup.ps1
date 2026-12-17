$ErrorActionPreference = 'Stop'
$root = [IO.Path]::GetFullPath('E:\Worknai Projects\InquiryExperts')
Set-Location -LiteralPath $root
function Snapshot { node -e "const f=require('fs'),out={};for(const p of ['C:/','E:/']){const s=f.statfsSync(p);out[p]=s.bavail*s.bsize}console.log(JSON.stringify(out))" | ConvertFrom-Json }
$records = @()
foreach ($relative in @('mobile/frontend/android/app/build','mobile/frontend/android/.gradle','website/admin-frontend/dist','website/frontend/dist')) {
  $target = [IO.Path]::GetFullPath((Join-Path $root $relative))
  if (!$target.StartsWith($root + '\', [StringComparison]::OrdinalIgnoreCase)) { throw 'Cleanup target outside workspace' }
  $before = Snapshot
  if (Test-Path -LiteralPath $target) {
    $item = Get-Item -LiteralPath $target -Force
    if ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Unexpected reparse point' }
    $links = Get-ChildItem -LiteralPath $target -Recurse -Force -Attributes ReparsePoint -ErrorAction Stop
    if ($links) { throw 'Unexpected nested reparse point' }
    Remove-Item -LiteralPath $target -Recurse -Force
  }
  $records += [pscustomobject]@{category='A';target=$target;before=$before;after=(Snapshot)}
  $records | ConvertTo-Json -Depth 5 | Set-Content -LiteralPath 'tmp/phase12-step10/approved-cleanup-A.json' -Encoding UTF8
  Write-Output ('Completed approved build folder: ' + $relative)
}
