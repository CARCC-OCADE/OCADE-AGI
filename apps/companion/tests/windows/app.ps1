# A small Windows program for the tests: the controls people meet in office apps, in English and in Hindi.
param([string]$Out, [int]$X = 100, [int]$Y = 100, [switch]$Dark)
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
[Windows.Forms.Application]::EnableVisualStyles()
$form = New-Object Windows.Forms.Form -Property @{ Text = 'OCADE test app'; Width = 720; Height = 560; StartPosition = 'Manual'; Location = "$X,$Y" }
if ($Dark) { $form.BackColor = 'Black'; $form.ForeColor = 'White' }
$row = 10
function Add($control, $name) {
  $control.Name = $name; $control.AccessibleName = $name; $control.Location = "20,$script:row"; $control.Width = 300
  $script:row += 36; $form.Controls.Add($control); return $control
}
$customer = Add (New-Object Windows.Forms.TextBox) 'Customer'
$hindi = Add (New-Object Windows.Forms.TextBox) 'ग्राहक का नाम'
$password = Add (New-Object Windows.Forms.TextBox -Property @{ UseSystemPasswordChar = $true; Text = 'hunter2-secret' }) 'Password'
$paid = Add (New-Object Windows.Forms.CheckBox -Property @{ Text = 'Invoice is ready' }) 'Invoice is ready'
$list = Add (New-Object Windows.Forms.ListBox -Property @{ Height = 60 }) 'Items'
'Tiles', 'Marble', 'Grout' | ForEach-Object { [void]$list.Items.Add($_) }
$row += 30
$save = Add (New-Object Windows.Forms.Button -Property @{ Text = 'Save record'; Height = 30 }) 'Save record'
$hindiSave = Add (New-Object Windows.Forms.Button -Property @{ Text = 'सहेजें'; Height = 30 }) 'सहेजें'
$delete = Add (New-Object Windows.Forms.Button -Property @{ Text = 'Delete record'; Height = 30 }) 'Delete record'
$off = Add (New-Object Windows.Forms.Button -Property @{ Text = 'Print'; Height = 30; Enabled = $false }) 'Print'
$write = { param($what) [IO.File]::WriteAllText($Out, (@{ what = $what; customer = $customer.Text; hindi = $hindi.Text; ready = $paid.Checked; item = [string]$list.SelectedItem; mouse = [string][Windows.Forms.Cursor]::Position } | ConvertTo-Json), [Text.Encoding]::UTF8) }
$save.Add_Click({ & $write 'saved' })
$hindiSave.Add_Click({ & $write 'hindi' })
$delete.Add_Click({ & $write 'deleted' })
[void]$form.ShowDialog()
