# Dibuja los iconos de las apps del equipo (tigre + puesto) a partir de assets/icon-512.png
#   powershell -ExecutionPolicy Bypass -File herramientas/iconos-apps.ps1
Add-Type -AssemblyName System.Drawing
$root = Split-Path $PSScriptRoot -Parent
$out = Join-Path $root 'assets\apps'
New-Item -ItemType Directory -Force $out | Out-Null
$src = [System.Drawing.Image]::FromFile((Join-Path $root 'assets\icon-512.png'))
foreach ($p in @(@('director','DIRECTOR'), @('coach','COACH'), @('asistente','ASISTENTE'))) {
  $b = New-Object System.Drawing.Bitmap 512, 512
  $g = [System.Drawing.Graphics]::FromImage($b)
  $g.SmoothingMode = 'AntiAlias'; $g.InterpolationMode = 'HighQualityBicubic'; $g.TextRenderingHint = 'AntiAliasGridFit'
  $g.Clear([System.Drawing.Color]::Black)
  # Solo el tigre (sin el texto TEAM AGUILAR), un poco mas grande
  $g.DrawImage($src, (New-Object System.Drawing.Rectangle 146, 92, 220, 212), (New-Object System.Drawing.Rectangle 170, 136, 170, 164), 'Pixel')
  # Etiqueta blanca con el puesto, dentro de la zona segura de los iconos redondos
  $x = 116; $y = 326; $w = 280; $h = 74; $r = 22
  $path = New-Object System.Drawing.Drawing2D.GraphicsPath
  $path.AddArc($x, $y, 2*$r, 2*$r, 180, 90); $path.AddArc($x+$w-2*$r, $y, 2*$r, 2*$r, 270, 90)
  $path.AddArc($x+$w-2*$r, $y+$h-2*$r, 2*$r, 2*$r, 0, 90); $path.AddArc($x, $y+$h-2*$r, 2*$r, 2*$r, 90, 90); $path.CloseFigure()
  $g.FillPath([System.Drawing.Brushes]::White, $path)
  $fmt = New-Object System.Drawing.StringFormat; $fmt.Alignment = 'Center'; $fmt.LineAlignment = 'Center'; $fmt.FormatFlags = 'NoWrap'
  $size = 60
  do { $size -= 1; $font = New-Object System.Drawing.Font 'Arial Black', $size, ([System.Drawing.FontStyle]::Regular), ([System.Drawing.GraphicsUnit]::Pixel) } while ($g.MeasureString($p[1], $font).Width -gt ($w - 6))
  $g.DrawString($p[1], $font, [System.Drawing.Brushes]::Black, (New-Object System.Drawing.RectangleF $x, ($y + 2), $w, $h), $fmt)
  $g.Dispose()
  foreach ($s in 512, 192, 180) {
    $t = New-Object System.Drawing.Bitmap $s, $s
    $h2 = [System.Drawing.Graphics]::FromImage($t); $h2.InterpolationMode = 'HighQualityBicubic'; $h2.PixelOffsetMode = 'HighQuality'
    $h2.DrawImage($b, (New-Object System.Drawing.Rectangle 0, 0, $s, $s)); $h2.Dispose()
    $t.Save((Join-Path $out "$($p[0])-$s.png"), [System.Drawing.Imaging.ImageFormat]::Png); $t.Dispose()
  }
  $b.Dispose()
}
$src.Dispose()
