Add-Type -AssemblyName System.Drawing

$portraitIds = @('ezreal','teemo','lux','garen','ashe','jinx','ahri','annie','leona','pyke')
$portraitRoot = Join-Path $PSScriptRoot '..\public\assets\hero-lobby'
$canvasWidth = 1024
$canvasHeight = 1536
$targetBaseline = 1490
$sidePadding = 12
$topPadding = 16

foreach ($heroId in $portraitIds) {
  $sourcePath = Join-Path $portraitRoot ($heroId + '.png')
  $sourceBitmap = [System.Drawing.Bitmap]::FromFile((Resolve-Path $sourcePath))
  if ($sourceBitmap.Width -ne $canvasWidth -or $sourceBitmap.Height -ne $canvasHeight) {
    $sourceBitmap.Dispose()
    throw "$heroId must be 1024x1536 before normalization."
  }

  $minX = $canvasWidth; $minY = $canvasHeight; $maxX = -1; $maxY = -1
  for ($y = 0; $y -lt $canvasHeight; $y++) {
    for ($x = 0; $x -lt $canvasWidth; $x++) {
      if ($sourceBitmap.GetPixel($x,$y).A -gt 20) {
        if ($x -lt $minX) { $minX = $x }; if ($x -gt $maxX) { $maxX = $x }
        if ($y -lt $minY) { $minY = $y }; if ($y -gt $maxY) { $maxY = $y }
      }
    }
  }
  if ($maxX -lt $minX -or $maxY -lt $minY) { $sourceBitmap.Dispose(); throw "$heroId has no visible subject." }

  $subjectWidth = $maxX - $minX + 1
  $subjectHeight = $maxY - $minY + 1
  $scaleLimit = [Math]::Min(($canvasWidth - 2 * $sidePadding) / $subjectWidth, ($targetBaseline - $topPadding) / $subjectHeight)
  $desiredScale = if ($heroId -eq 'ezreal') { 1.10 } else { 1.0 }
  $fitScale = [Math]::Min($desiredScale, $scaleLimit)
  $destWidth = [int][Math]::Round($canvasWidth * $fitScale)
  $destHeight = [int][Math]::Round($canvasHeight * $fitScale)
  $subjectCenterX = ($minX + $maxX) / 2.0
  $destX = [int][Math]::Round(500 - $subjectCenterX * $fitScale)
  $destY = [int][Math]::Round($targetBaseline - $maxY * $fitScale)

  $canvas = [System.Drawing.Bitmap]::new($canvasWidth,$canvasHeight,[System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
  $graphics = [System.Drawing.Graphics]::FromImage($canvas)
  $graphics.CompositingMode = [System.Drawing.Drawing2D.CompositingMode]::SourceCopy
  $graphics.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
  $graphics.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
  $graphics.Clear([System.Drawing.Color]::FromArgb(0,0,0,0))
  $destination = [System.Drawing.Rectangle]::new($destX,$destY,$destWidth,$destHeight)
  $sourceRect = [System.Drawing.Rectangle]::new(0,0,$canvasWidth,$canvasHeight)
  $graphics.DrawImage($sourceBitmap,$destination, $sourceRect, [System.Drawing.GraphicsUnit]::Pixel)
  $graphics.Dispose(); $sourceBitmap.Dispose()

  # Reserve this exact corner for the lobby's bottom-right UI crop.
  $occupiedReserved = 0
  for ($y = $canvasHeight - 60; $y -lt $canvasHeight; $y++) {
    for ($x = $canvasWidth - 160; $x -lt $canvasWidth; $x++) {
      if ($canvas.GetPixel($x,$y).A -gt 20) { $occupiedReserved++ }
      $canvas.SetPixel($x,$y,[System.Drawing.Color]::FromArgb(0,0,0,0))
    }
  }

  $visibleBottom = -1
  for ($y = $canvasHeight - 1; $y -ge 0 -and $visibleBottom -lt 0; $y--) {
    for ($x = 0; $x -lt $canvasWidth; $x++) {
      if ($canvas.GetPixel($x,$y).A -gt 20) { $visibleBottom = $y; break }
    }
  }
  $temporaryPath = $sourcePath + '.normalized.png'
  $canvas.Save($temporaryPath,[System.Drawing.Imaging.ImageFormat]::Png)
  $canvas.Dispose()
  Move-Item -LiteralPath $temporaryPath -Destination $sourcePath -Force
  Write-Output "$heroId baseline=$visibleBottom reserved-visible-pixels-before-mask=$occupiedReserved scale=$([Math]::Round($fitScale,3))"
}
