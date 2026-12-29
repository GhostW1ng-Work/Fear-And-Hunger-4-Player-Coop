param([Parameter(Mandatory=$true)][ValidateSet('GitHub','Nexus')]$Target)
$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.IO.Compression, System.IO.Compression.FileSystem
$root=Split-Path $PSScriptRoot -Parent
$version=[regex]::Match([IO.File]::ReadAllText((Join-Path $root 'plugins\LookOutsideOnline.js')), "COOP_VERSION = '([0-9.]+)'").Groups[1].Value
if(!$version){throw 'Missing version'}
$name="Fear-and-Hunger-Online-Coop-v$version"
$dist=Join-Path $root 'dist'
New-Item -ItemType Directory -Path $dist -Force | Out-Null
$out=Join-Path $dist "$name-$Target.zip"
$files=[ordered]@{}
foreach($doc in 'README.md','README.ru.md','LANGUAGES.md','docs/ADD_LANGUAGE.md','docs/ADD_LANGUAGE.ru.md','LICENSE','CHANGELOG.md','docs/GAMEPLAY.md','docs/GAMEPLAY.ru.md','docs/NETPLAY.md','docs/NETPLAY.ru.md','docs/DOOR_LINES.md','docs/ENDING_FOURTH_FESTIVAL.md','docs/FREE_CONTESTANTS.en.md','docs/FREE_CONTESTANTS.md','docs/PERKELE_TOGETHER.md','docs/PERKELE_TOGETHER.en.md'){$files[$doc]=$doc}
$prefix=''
if($Target -eq 'GitHub'){
 $prefix="$name/"
 $files['install.bat']='install.bat'
 $files['install.ps1']='install.ps1'
 $files['extras/main.js']='extras/main.js'
}else{
 $files['docs/INSTALL_MANUAL.txt']='INSTALL.txt'
 $files['extras/main.js']='www/js/main.js'
}
foreach($plugin in 'LookOutsideOnline','LocalCoop_FearHunger','LocalCoop_Net','LocalCoop_QuickSave'){
 $src="plugins/$plugin.js"
 $files[$src]=if($Target -eq 'Nexus'){"www/js/$src"}else{$src}
}
$files['extras/coop_languages.js']=if($Target -eq 'Nexus'){'www/js/coop_languages.js'}else{'extras/coop_languages.js'}
foreach($code in 'es','pt-br','fr','de'){
 $dict="termina-$code.json"
 $files["extras/$dict"]=if($Target -eq 'Nexus'){"www/js/$dict"}else{"extras/$dict"}
}
$langRoot=Join-Path $root 'extras/lang'
foreach($dir in 'ru-termina','ru-fh1'){
 if(!(Test-Path (Join-Path $langRoot "$dir/data/System.json"))){throw "Missing release input extras/lang/$dir"}
 foreach($item in Get-ChildItem -LiteralPath (Join-Path $langRoot $dir) -Recurse -File){
  $rel=$item.FullName.Substring($langRoot.Length+1).Replace('\','/')
  if($rel -notmatch '^ru-(termina|fh1)/(ABOUT\.txt|data/\w+\.json|js/(plugins/)?\w+\.js|img/.+\.(png|rpgmvp))$'){continue}
  $files["extras/lang/$rel"]=if($Target -eq 'Nexus'){"www/lang/$rel"}else{"extras/lang/$rel"}
 }
}
$tmp=Join-Path $dist ([guid]::NewGuid().ToString('N')+'.tmp')
$zip=[IO.Compression.ZipFile]::Open($tmp,'Create')
try{
 foreach($src in $files.Keys){
  [void][IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip,(Join-Path $root $src),($prefix+$files[$src]),'Optimal')
 }
}finally{$zip.Dispose()}
$zip=[IO.Compression.ZipFile]::OpenRead($tmp)
try{
 if($zip.Entries.Count -ne $files.Count){throw 'Unexpected archive contents'}
 foreach($src in $files.Keys){
  $stream=$zip.GetEntry($prefix+$files[$src]).Open()
  try{
   if((Get-FileHash -InputStream $stream).Hash -ne (Get-FileHash -LiteralPath (Join-Path $root $src)).Hash){throw $src}
  }finally{$stream.Dispose()}
 }
}finally{$zip.Dispose()}
Move-Item -LiteralPath $tmp -Destination $out -Force
Get-Item -LiteralPath $out | Select-Object Name,Length
