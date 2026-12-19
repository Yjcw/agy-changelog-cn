Set sh = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")
scriptDir = fso.GetParentFolderName(WScript.ScriptFullName)
worker = fso.BuildPath(scriptDir, "popup-worker.mjs")
sh.Run "node """ & worker & """ --open", 0, True
