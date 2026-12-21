param(
    [string]$PrototypeRoot
)

Add-Type -AssemblyName System.Drawing

$projectRoot = Split-Path -Parent $PSScriptRoot
if (-not $PrototypeRoot) {
    $PrototypeRoot = Join-Path $projectRoot 'assets\hd-portrait-prototype'
}
$prototypeRoot = $PrototypeRoot
$sourceRoot = Join-Path $prototypeRoot 'source'
$maximumSourceBytes = 52428800

function Test-PortraitSource {
    param($Portrait, [string]$Path)

    $file = [System.IO.File]::OpenRead($Path)
    try {
        if ($file.Length -lt 33 -or $file.Length -gt $maximumSourceBytes) {
            throw "Invalid source size for $($Portrait.SkinCode): $($file.Length) bytes."
        }
        $signature = New-Object byte[] 8
        if ($file.Read($signature, 0, 8) -ne 8 -or [System.BitConverter]::ToString($signature) -ne '89-50-4E-47-0D-0A-1A-0A') {
            throw "Source is not a PNG for $($Portrait.SkinCode)."
        }
    }
    finally {
        $file.Dispose()
    }

    $bitmap = [System.Drawing.Bitmap]::new($Path)
    try {
        if ($bitmap.Width -ne $Portrait.SourceWidth -or $bitmap.Height -ne $Portrait.SourceHeight) {
            throw "Unexpected source dimensions for $($Portrait.SkinCode): $($bitmap.Width)x$($bitmap.Height)."
        }
    }
    finally {
        $bitmap.Dispose()
    }
}

function Save-BoundedPortraitDownload {
    param([string]$Uri, [string]$Path, [long]$MaximumBytes)

    $request = [System.Net.HttpWebRequest]::Create($Uri)
    $request.Timeout = 90000
    $request.ReadWriteTimeout = 90000
    $request.AllowWriteStreamBuffering = $false
    $response = $request.GetResponse()
    try {
        if ($response.ContentLength -gt $MaximumBytes) {
            throw "Download exceeds the $MaximumBytes byte limit."
        }
        $input = $response.GetResponseStream()
        $output = [System.IO.File]::Create($Path)
        try {
            $buffer = New-Object byte[] 65536
            [long]$total = 0
            while (($read = $input.Read($buffer, 0, $buffer.Length)) -gt 0) {
                $total += $read
                if ($total -gt $MaximumBytes) {
                    throw "Download exceeds the $MaximumBytes byte limit."
                }
                $output.Write($buffer, 0, $read)
            }
        }
        finally {
            $output.Dispose()
            $input.Dispose()
        }
    }
    finally {
        $response.Dispose()
    }
}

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
            Save-BoundedPortraitDownload -Uri $portrait.Url -Path $downloadPath -MaximumBytes $maximumSourceBytes
            Test-PortraitSource -Portrait $portrait -Path $downloadPath
            Move-Item -LiteralPath $downloadPath -Destination $portrait.Source
        }
        finally {
            if (Test-Path -LiteralPath $downloadPath) {
                Remove-Item -LiteralPath $downloadPath -Force
            }
        }
    }

    Test-PortraitSource -Portrait $portrait -Path $portrait.Source
    $source = [System.Drawing.Bitmap]::new($portrait.Source)
    try {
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
