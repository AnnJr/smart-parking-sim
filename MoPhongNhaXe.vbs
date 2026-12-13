Set fso = CreateObject("Scripting.FileSystemObject")
Set shell = CreateObject("WScript.Shell")
dir = fso.GetParentFolderName(WScript.ScriptFullName)
shell.CurrentDirectory = dir

' Check if port 5173 is already listening (using quick PowerShell TcpClient check hidden)
Function IsPortOpen()
    Dim rc
    rc = shell.Run("powershell -NoProfile -WindowStyle Hidden -Command ""try { $c = New-Object Net.Sockets.TcpClient('127.0.0.1', 5173); $c.Close(); exit 0 } catch { exit 1 }""", 0, True)
    IsPortOpen = (rc = 0)
End Function

If Not IsPortOpen() Then
    ' Run Vite preview directly with node (hidden window = 0, no CMD popup)
    shell.Run "node ""node_modules\vite\bin\vite.js"" preview --port 5173 --host 127.0.0.1", 0, False
    Dim i
    For i = 1 To 40
        WScript.Sleep 80
        If IsPortOpen() Then Exit For
    Next
End If

shell.Run "http://127.0.0.1:5173", 1, False
