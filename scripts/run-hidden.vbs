Set sh = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")
scriptDir = fso.GetParentFolderName(WScript.ScriptFullName)
worker = fso.BuildPath(scriptDir, "popup-worker.mjs")
sh.Run "node """ & worker & """ --if-running", 0, True
