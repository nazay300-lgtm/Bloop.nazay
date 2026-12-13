@echo off
setlocal
 title Bloop - Official installer
 echo Bloop - Official installer
 echo Downloading the latest official Windows release from GitHub...
 powershell.exe -NoLogo -NoProfile -Command "$ErrorActionPreference='Stop'; $ProgressPreference='Continue'; [Net.ServicePointManager]::SecurityProtocol=[Net.SecurityProtocolType]::Tls12; $dir=$null; try { $repo='nazay300-lgtm/Bloop.nazay'; $r=Invoke-RestMethod -Uri ('https://api.github.com/repos/'+$repo+'/releases/latest') -Headers @{'User-Agent'='Bloop-Download';'Accept'='application/vnd.github+json'}; if($r.tag_name -notmatch '^v([0-9]+\.[0-9]+\.[0-9]+)$'){throw 'No stable release available.'}; $v=$Matches[1]; if([version]$v -lt [version]'2.0.7'){throw 'The first official release is not published yet. Try again after publication.'}; $name='Bloop-Setup-'+$v+'.exe'; $a=@($r.assets | Where-Object {$_.name -eq $name}); if($a.Count -ne 1){throw 'Installer not found.'}; $url='https://github.com/'+$repo+'/releases/download/'+$r.tag_name+'/'+$name; if($a[0].browser_download_url -cne $url -or $a[0].digest -notmatch '^sha256:[a-fA-F0-9]{64}$'){throw 'Missing or invalid release verification data.'}; $expected=$a[0].digest.Substring(7); $dir=Join-Path ([IO.Path]::GetTempPath()) ('BloopInstall-'+[Guid]::NewGuid().ToString('N')); New-Item -ItemType Directory -Path $dir | Out-Null; $file=Join-Path $dir $name; Write-Host ('Downloading Bloop '+$v+'...'); Invoke-WebRequest -UseBasicParsing -Uri $url -OutFile $file; if((Get-Item -LiteralPath $file).Length -ne $a[0].size -or (Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash -ine $expected){throw 'Installer checksum mismatch. Installation cancelled.'}; Write-Host 'Download verified. Opening the installer...'; $p=Start-Process -FilePath $file -Wait -PassThru; if($p.ExitCode -ne 0){throw ('Installer exited with code '+$p.ExitCode)}; Write-Host 'Installation finished.' } catch { Write-Host ('ERROR: '+$_.Exception.Message) -ForegroundColor Red; exit 1 } finally { if($dir -and (Test-Path -LiteralPath $dir)){Remove-Item -LiteralPath $dir -Recurse -Force -ErrorAction SilentlyContinue} }"
 if errorlevel 1 (
 echo.
 echo Installation did not finish. Check the message above.
 pause
 exit /b 1
 )
 echo.
 pause
