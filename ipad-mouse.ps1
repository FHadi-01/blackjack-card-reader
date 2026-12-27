<#
  Makes this PC a Bluetooth mouse for the iPad. Uses only what Windows already has:
  no driver, no extra hardware, no admin rights. serve.js starts it and stops it.

  In:  one command per line    <id> point <x> <y>    move the pointer there
                               <id> press <x> <y>    move there, then press and let go
       x and y run from 0 to 1 across the iPad's screen. The end of input ends the program.
  Out: one JSON object per line  {"state":"waiting|connected|error","text":"..."}  or  {"id":1,"ok":true}

  That Windows can do this, and that Apple devices follow an absolute pointer exactly, was
  measured by the phoneuse project (MIT licence, https://github.com/lxe/phoneuse). The shape
  of the pointer report below follows theirs.
#>
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false
function Say($o) { [Console]::Out.WriteLine(($o | ConvertTo-Json -Compress)); [Console]::Out.Flush() }
function State($name, $text) { if ("$name$text" -ne $script:told) { $script:told = "$name$text"; Say @{ state = $name; text = $text } } }

Add-Type -AssemblyName System.Runtime.WindowsRuntime
$null = [Windows.Devices.Bluetooth.BluetoothAdapter, Windows.Devices.Bluetooth, ContentType = WindowsRuntime]
$null = [Windows.Devices.Bluetooth.BluetoothLEDevice, Windows.Devices.Bluetooth, ContentType = WindowsRuntime]
$null = [Windows.Devices.Bluetooth.GenericAttributeProfile.GattServiceProvider, Windows.Devices.Bluetooth, ContentType = WindowsRuntime]
$null = [Windows.Devices.Radios.Radio, Windows.Devices.Radios, ContentType = WindowsRuntime]
$null = [Windows.Devices.Enumeration.DeviceInformation, Windows.Devices.Enumeration, ContentType = WindowsRuntime]
$Info = [Windows.Devices.Enumeration.DeviceInformation]
$G = 'Windows.Devices.Bluetooth.GenericAttributeProfile'
$asTask = [System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' }
function Wait-For($operation, [type]$type, $ms = 8000) {
  $task = $asTask.MakeGenericMethod($type).Invoke($null, @($operation))
  if (-not $task.Wait($ms)) { throw 'Bluetooth did not answer in time' }
  $task.Result
}
function Bytes([byte[]]$b) { [System.Runtime.InteropServices.WindowsRuntime.WindowsRuntimeBufferExtensions]::AsBuffer($b) }
function Id([int]$short) { [guid]('0000{0:x4}-0000-1000-8000-00805f9b34fb' -f $short) }
function Good($result, $what) { if ("$($result.Error)" -ne 'Success') { throw "Windows refused the ${what}: $($result.Error)" } }

# Report 1 is an ordinary mouse, which makes the iPad show its pointer. Report 2 is the one used:
# a button, then x and y as places on the screen from 0 to 32767.
[byte[]]$map = @(
  0x05,1,0x09,2,0xA1,1,0x85,1,0x09,1,0xA1,0,0x05,9,0x19,1,0x29,3,0x15,0,0x25,1,0x95,3,0x75,1,0x81,2,0x95,1,0x75,5,0x81,3,
  0x05,1,0x09,0x30,0x09,0x31,0x15,0x81,0x25,0x7F,0x75,8,0x95,2,0x81,6,0xC0,0xC0,
  0x05,1,0x09,2,0xA1,1,0x85,2,0x09,1,0xA1,0,0x05,9,0x19,1,0x29,3,0x15,0,0x25,1,0x95,3,0x75,1,0x81,2,0x95,1,0x75,5,0x81,3,
  0x05,1,0x09,0x30,0x09,0x31,0x15,0,0x26,0xFF,0x7F,0x75,16,0x95,2,0x81,2,0xC0,0xC0)

function Add-Part($service, [int]$uuid, $properties, $value, $locked = $true) {
  $p = New-Object "$G.GattLocalCharacteristicParameters"
  $p.CharacteristicProperties = $properties
  if ($locked) { $p.ReadProtectionLevel = 'EncryptionRequired'; $p.WriteProtectionLevel = 'EncryptionRequired' } # makes the iPad pair first
  if ($value) { $p.StaticValue = Bytes $value }
  $r = Wait-For ($service.CreateCharacteristicAsync((Id $uuid), $p)) ([type]"$G.GattLocalCharacteristicResult")
  Good $r ('part {0:X}' -f $uuid); $r.Characteristic
}
function New-Service([int]$uuid) {
  $r = Wait-For ([Windows.Devices.Bluetooth.GenericAttributeProfile.GattServiceProvider]::CreateAsync((Id $uuid))) ([type]"$G.GattServiceProviderResult")
  Good $r ('service {0:X}' -f $uuid); $r.ServiceProvider
}
function Start-Offer($provider) {
  $a = New-Object "$G.GattServiceProviderAdvertisingParameters"
  $a.IsConnectable = $true; $a.IsDiscoverable = $true
  $provider.StartAdvertising($a)
}

# Windows sends to every device that joined, and a phone paired with this PC can join too. Only one may get
# the pointer: the one called iPad. If no device has that name, one that joined alone is taken.
# joined: @{ id; name } of each. known: the names this PC knows. Answers @{ id; text }, with id '' for none.
function Select-One($joined, $known) {
  $joined = @($joined); $ipads = @($joined | Where-Object { $_.name -match 'iPad' })
  $one = if ($ipads.Count -eq 1) { $ipads[0] } elseif ($joined.Count -eq 1 -and -not @($known | Where-Object { $_ -match 'iPad' }).Count) { $joined[0] }
  if ($one) { return @{ id = $one.id; text = $(if ($one.name -and $one.name -notmatch 'iPad') { "$($one.name) is connected." } else { 'The iPad is connected.' }) } }
  $names = (@($joined | ForEach-Object { if ($_.name) { $_.name } else { 'a device without a name' } }) | Sort-Object) -join ', '
  if ($joined.Count) { @{ id = ''; text = "Joined: $names. I can't tell that this is the iPad, so nothing is sent. Turn Bluetooth off on the other device, then tap $env:COMPUTERNAME in the iPad's Bluetooth settings." } } else { @{ id = ''; text = '' } }
}

$providers = @(); $script:last = $null
try {
  $adapter = Wait-For ([Windows.Devices.Bluetooth.BluetoothAdapter]::GetDefaultAsync()) ([Windows.Devices.Bluetooth.BluetoothAdapter])
  if (-not $adapter) { throw 'This PC has no Bluetooth.' }
  if (-not $adapter.IsPeripheralRoleSupported) { throw 'The Bluetooth in this PC cannot act as a mouse.' }
  $radio = Wait-For ($adapter.GetRadioAsync()) ([Windows.Devices.Radios.Radio])
  if ($radio -and "$($radio.State)" -ne 'On') { throw 'Bluetooth is off on this PC. Turn it on in Windows settings and try again.' }

  $hid = New-Service 0x1812; $providers += $hid
  $null = Add-Part $hid.Service 0x2A4A 'Read' @(0x11, 1, 0, 2)
  $null = Add-Part $hid.Service 0x2A4B 'Read' $map
  $null = Add-Part $hid.Service 0x2A4C 'WriteWithoutResponse' $null $false
  $reports = @{}
  foreach ($r in @(@(1, 3), @(2, 5))) {
    $c = Add-Part $hid.Service 0x2A4D 'Read, Notify' (New-Object byte[] $r[1])
    $d = New-Object "$G.GattLocalDescriptorParameters"
    $d.StaticValue = Bytes @($r[0], 1); $d.ReadProtectionLevel = 'EncryptionRequired'
    Good (Wait-For ($c.CreateDescriptorAsync((Id 0x2908), $d)) ([type]"$G.GattLocalDescriptorResult")) 'report label'
    $reports[$r[0]] = $c
  }
  $battery = New-Service 0x180F; $providers += $battery
  $null = Add-Part $battery.Service 0x2A19 'Read, Notify' @(100) $false
  foreach ($p in $providers) { Start-Offer $p }
  Start-Sleep -Milliseconds 1200
  if ("$($hid.AdvertisementStatus)" -notlike 'Started*') { throw "Windows did not start offering the mouse ($($hid.AdvertisementStatus))." }

  $script:chosen = @{ key = ''; id = ''; text = ''; at = [DateTime]::Now }
  function Get-Joined { @($reports[2].SubscribedClients | Where-Object { "$($_.Session.SessionStatus)" -eq 'Active' }) }
  function Get-Ipad { # the device that gets the pointer, or nothing
    $all = @(Get-Joined); $ids = @($all | ForEach-Object { "$($_.Session.DeviceId.Id)" }); $key = ($ids | Sort-Object) -join ' '
    if ($key -ne $script:chosen.key -or ($key -and -not $script:chosen.id -and ([DateTime]::Now - $script:chosen.at).TotalSeconds -gt 5)) { # a name can take a moment to arrive
      $joined = @($ids | Select-Object -Unique | ForEach-Object { $id = $_; @{ id = $id; name = $(try { (Wait-For ($Info::CreateFromIdAsync($id)) $Info 2000).Name } catch { '' }) } })
      $known = @(try { (Wait-For ($Info::FindAllAsync([Windows.Devices.Bluetooth.BluetoothLEDevice]::GetDeviceSelector())) ([Windows.Devices.Enumeration.DeviceInformationCollection]) 3000) | ForEach-Object { $_.Name } } catch { })
      $script:chosen = (Select-One $joined $known) + @{ key = $key; at = [DateTime]::Now }
    }
    $all | Where-Object { "$($_.Session.DeviceId.Id)" -eq $script:chosen.id } | Select-Object -First 1
  }
  function Send($x, $y, $button) {
    [byte[]]$b = @($button, ($x -band 255), ($x -shr 8), ($y -band 255), ($y -shr 8))
    $ipad = Get-Ipad
    if (-not $ipad) { throw 'The iPad is not connected.' }
    $one = [Windows.Devices.Bluetooth.GenericAttributeProfile.GattClientNotificationResult]
    $sent = if (@(Get-Joined).Count -eq 1) { Wait-For ($reports[2].NotifyValueAsync((Bytes $b))) ([System.Collections.Generic.IReadOnlyList[Windows.Devices.Bluetooth.GenericAttributeProfile.GattClientNotificationResult]]) }
      else { Wait-For ($reports[2].NotifyValueAsync((Bytes $b), $ipad)) $one }
    if (-not @($sent | Where-Object { "$($_.Status)" -eq 'Success' }).Count) { throw 'The iPad did not take it.' }
    Start-Sleep -Milliseconds 30
  }
  # 0.0 and 1.0, not 0 and 1: with a whole number, Max and Min round the other one too, and every place becomes a corner.
  function Get-Place([double]$part) { [int][math]::Round([math]::Min(1.0, [math]::Max(0.0, $part)) * 32767) }
  function Invoke-Pointer($what, $fx, $fy) {
    if (-not (Get-Ipad)) { throw 'The iPad is not connected.' }
    $x = Get-Place $fx; $y = Get-Place $fy
    # The same place twice in a row counts as no movement, so step aside first.
    if ("$x,$y" -eq $script:last) { Send ([math]::Abs($x - 8)) $y 0 }
    Send $x $y 0; $script:last = "$x,$y"
    if ($what -eq 'press') {
      Start-Sleep -Milliseconds 120
      try { Send $x $y 1; Start-Sleep -Milliseconds 90 } finally { Send $x $y 0 } # never leave the button down
    }
  }

  State 'waiting' "Waiting for the iPad. On the iPad, open Settings, Bluetooth and tap $env:COMPUTERNAME."
  $in = New-Object System.IO.StreamReader ([Console]::OpenStandardInput())
  $next = $in.ReadLineAsync(); $offered = [DateTime]::Now
  while ($true) {
    if ($next.Wait(300)) {
      $line = $next.Result
      if ($null -eq $line) { break }
      $w = $line.Trim() -split '\s+'
      try {
        if ($w.Count -ne 4 -or $w[1] -notin 'point', 'press') { throw 'Unknown command.' }
        $inv = [Globalization.CultureInfo]::InvariantCulture
        Invoke-Pointer $w[1] ([double]::Parse($w[2], $inv)) ([double]::Parse($w[3], $inv))
        Say @{ id = [int]$w[0]; ok = $true }
      } catch { $e = $_.Exception; while ($e.InnerException) { $e = $e.InnerException }; Say @{ id = [int]$w[0]; ok = $false; error = $e.Message } }
      $next = $in.ReadLineAsync()
    }
    if (Get-Ipad) { State 'connected' $script:chosen.text }
    else {
      State 'waiting' $(if ($script:chosen.text) { $script:chosen.text } else { "Waiting for the iPad. On the iPad, open Settings, Bluetooth and tap $env:COMPUTERNAME." })
      # Some adapters stop offering after a connection. Offer again so the iPad can come back.
      if (([DateTime]::Now - $offered).TotalSeconds -gt 5) { $offered = [DateTime]::Now; if ("$($hid.AdvertisementStatus)" -notlike 'Started*') { try { Start-Offer $hid } catch { } } }
    }
  }
} catch {
  $e = $_.Exception; while ($e.InnerException) { $e = $e.InnerException }
  State 'error' ($e.Message + $(if ($env:MOUSE_DEBUG) { ' | ' + $_.ScriptStackTrace }))
  exit 1
} finally { foreach ($p in $providers) { try { $p.StopAdvertising() } catch { } } }
