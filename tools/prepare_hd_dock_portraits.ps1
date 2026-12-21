Add-Type -AssemblyName System.Drawing

$projectRoot = Split-Path -Parent $PSScriptRoot
$prototypeRoot = Join-Path $projectRoot 'assets\hd-portrait-prototype'
$sourceRoot = Join-Path $prototypeRoot 'source'

$portraits = @(
    @{
        SkinCode = 'nabulesi_3'
        Url = 'https://azlassets.nagami.moe/JP/painting/nabulesi_3.png'
        Source = Join-Path $sourceRoot 'nabulesi_3.png'
        Output = Join-Path $prototypeRoot 'napoli-hd.png'
        SourceWidth = 3814
        SourceHeight = 2544
        Crop = [System.Drawing.Rectangle]::new(2097, 650, 420, 560)
    },
    @{
        SkinCode = 'jinluhao_3'
        Url = 'https://azlassets.nagami.moe/JP/painting/jinluhao_3.png'
        Source = Join-Path $sourceRoot 'jinluhao_3.png'
        Output = Join-Path $prototypeRoot 'golden-hind-hd.png'
        SourceWidth = 3161
        SourceHeight = 2451
        Crop = [System.Drawing.Rectangle]::new(1010, 420, 430, 573)
    }
)

foreach ($portrait in $portraits) {
    if (-not (Test-Path -LiteralPath $portrait.Source -PathType Leaf)) {
        New-Item -ItemType Directory -Path $sourceRoot -Force | Out-Null
        $downloadPath = $portrait.Source + '.part'
        try {
            Invoke-WebRequest -Uri $portrait.Url -OutFile $downloadPath -TimeoutSec 90
            Move-Item -LiteralPath $downloadPath -Destination $portrait.Source
        }
        finally {
            if (Test-Path -LiteralPath $downloadPath) {
                Remove-Item -LiteralPath $downloadPath -Force
            }
        }
    }

    $source = [System.Drawing.Bitmap]::new($portrait.Source)
    try {
        if ($source.Width -ne $portrait.SourceWidth -or $source.Height -ne $portrait.SourceHeight) {
            throw "Unexpected source dimensions for $($portrait.SkinCode): $($source.Width)x$($source.Height)."
        }
        $crop = $portrait.Crop
        if ($crop.Right -gt $source.Width -or $crop.Bottom -gt $source.Height) {
            throw "The configured crop exceeds the source bounds for $($portrait.SkinCode)."
        }

        $output = [System.Drawing.Bitmap]::new(432, 576, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
        try {
            $graphics = [System.Drawing.Graphics]::FromImage($output)
            try {
                $graphics.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
                $graphics.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
                $graphics.DrawImage(
                    $source,
                    [System.Drawing.Rectangle]::new(0, 0, 432, 576),
                    $crop,
                    [System.Drawing.GraphicsUnit]::Pixel
                )
                $temporaryOutput = $portrait.Output + '.part'
                try {
                    $output.Save($temporaryOutput, [System.Drawing.Imaging.ImageFormat]::Png)
                    Move-Item -LiteralPath $temporaryOutput -Destination $portrait.Output -Force
                }
                finally {
                    if (Test-Path -LiteralPath $temporaryOutput) {
                        Remove-Item -LiteralPath $temporaryOutput -Force
                    }
                }
            }
            finally {
                $graphics.Dispose()
            }
        }
        finally {
            $output.Dispose()
        }
    }
    finally {
        $source.Dispose()
    }

    Write-Output "$($portrait.SkinCode) -> $($portrait.Output)"
}
