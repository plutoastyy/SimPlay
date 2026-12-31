Option Explicit
Dim files, shell, folder, pythonw, appScript
Set files = CreateObject("Scripting.FileSystemObject")
Set shell = CreateObject("WScript.Shell")
folder = files.GetParentFolderName(WScript.ScriptFullName)
pythonw = files.BuildPath(folder, ".venv\Scripts\pythonw.exe")
appScript = files.BuildPath(folder, "app.py")
If Not files.FileExists(pythonw) Then
    MsgBox "Run the installer (1_*.bat) before opening SimPlay.", vbExclamation, "SimPlay 0.3.7.1"
    WScript.Quit 1
End If
shell.CurrentDirectory = folder
shell.Run """" & pythonw & """ """ & appScript & """", 0, False
