[CmdletBinding()]
param(
    [Parameter(Mandatory)]
    [ValidatePattern('^[\w.][\w.-]*@[\w.][\w.-]*$')]
    [string]$SshTarget,

    [ValidateRange(1, 65535)]
    [int]$Port = 22,

    [string]$IdentityFile,

    [string]$JarPath
)

$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent $PSScriptRoot
$web = Join-Path $repo 'share-web'
$helper = Join-Path $repo 'deploy/vm/update_release.py'

function Invoke-Checked {
    param([string]$Program, [string[]]$Arguments)
    & $Program @Arguments
    if ($LASTEXITCODE -ne 0) { throw "$Program exited with status $LASTEXITCODE." }
}

$sshOptions = @('-o', 'StrictHostKeyChecking=yes', '-o', 'ConnectTimeout=10')
if ($IdentityFile) {
    $sshOptions += @('-i', (Resolve-Path -LiteralPath $IdentityFile).Path)
}

$remote = $null
$local = [IO.Path]::Combine([IO.Path]::GetTempPath(), ('share-release-' + [guid]::NewGuid().ToString('N')))
New-Item -ItemType Directory -Path $local | Out-Null
try {
    if ($JarPath) {
        $upload = (Resolve-Path -LiteralPath $JarPath).Path
        $mode = '--jar'
    } else {
        Push-Location $web
        try {
            if (-not (Test-Path -LiteralPath 'node_modules/vite')) {
                if (Test-Path -LiteralPath 'package-lock.json') {
                    Invoke-Checked npm @('ci')
                } else {
                    Invoke-Checked npm @('install')
                }
            }
            Invoke-Checked npm @('run', 'build')
        } finally {
            Pop-Location
        }
        $upload = Join-Path $local 'frontend.zip'
        [IO.Compression.ZipFile]::CreateFromDirectory((Join-Path $web 'dist'), $upload)
        $mode = '--web'
    }

    $remote = & ssh @sshOptions -p $Port $SshTarget 'mktemp -d /tmp/share-release.XXXXXXXX'
    if ($LASTEXITCODE -ne 0 -or $remote -cnotmatch '^/tmp/share-release\.[A-Za-z0-9]+$') {
        $remote = $null
        throw 'Could not create a staging directory on the VM.'
    }
    Invoke-Checked scp ($sshOptions + @('-P', "$Port", $helper, "${SshTarget}:$remote/update_release.py"))
    Invoke-Checked scp ($sshOptions + @('-P', "$Port", $upload, "${SshTarget}:$remote/artifact"))
    $prefix = if ($SshTarget.StartsWith('root@')) { '' } else { 'sudo -n ' }
    Invoke-Checked ssh ($sshOptions + @('-p', "$Port", $SshTarget, "${prefix}python3 '$remote/update_release.py' $mode '$remote/artifact'"))
} finally {
    if ($remote) {
        & ssh @sshOptions -p $Port $SshTarget "rm -f -- '$remote/update_release.py' '$remote/artifact' && rmdir -- '$remote'"
    }
    foreach ($file in 'frontend.zip') {
        $path = Join-Path $local $file
        if (Test-Path -LiteralPath $path) { Remove-Item -LiteralPath $path -ErrorAction SilentlyContinue }
    }
    Remove-Item -LiteralPath $local -ErrorAction SilentlyContinue
}
