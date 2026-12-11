param(
  [Parameter(Mandatory=$true)][string]$InputPath,
  [Parameter(Mandatory=$true)][string]$OutputPath,
  [ValidateRange(1,16)][int]$Columns=4,
  [ValidateRange(1,16)][int]$Rows=2,
  [ValidateRange(64,2048)][int]$CellSize=448
)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
$sourcePath = (Resolve-Path -LiteralPath $InputPath).Path
$outPath = [System.IO.Path]::GetFullPath($OutputPath)
$outDir = [System.IO.Path]::GetDirectoryName($outPath)
[System.IO.Directory]::CreateDirectory($outDir) | Out-Null
$source = [System.Drawing.Bitmap]::FromFile($sourcePath)
$target = [System.Drawing.Bitmap]::new($Columns * $CellSize, $Rows * $CellSize, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
$graphics = [System.Drawing.Graphics]::FromImage($target)
try {
  $graphics.Clear([System.Drawing.Color]::Transparent)
  $graphics.CompositingMode = [System.Drawing.Drawing2D.CompositingMode]::SourceCopy
  $graphics.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
  $graphics.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
  for ($row = 0; $row -lt $Rows; $row++) {
    for ($column = 0; $column -lt $Columns; $column++) {
      $left = [single]($column * $source.Width / $Columns)
      $top = [single]($row * $source.Height / $Rows)
      $width = [single]($source.Width / $Columns)
      $height = [single]($source.Height / $Rows)
      $srcRect = [System.Drawing.RectangleF]::new($left, $top, $width, $height)
      $dstRect = [System.Drawing.RectangleF]::new([single]($column * $CellSize), [single]($row * $CellSize), [single]$CellSize, [single]$CellSize)
      $graphics.DrawImage($source, $dstRect, $srcRect, [System.Drawing.GraphicsUnit]::Pixel)
    }
  }
  $target.Save($outPath, [System.Drawing.Imaging.ImageFormat]::Png)
} finally {
  $graphics.Dispose()
  $target.Dispose()
  $source.Dispose()
}
Write-Output "Normalized ${Columns}x${Rows} atlas to ${CellSize}px cells: $outPath"
