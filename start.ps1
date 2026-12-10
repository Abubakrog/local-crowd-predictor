# Starts the API (port 8000) and the web app (port 3000) in two windows.
Start-Process powershell -ArgumentList '-NoExit', '-Command', "Set-Location '$PSScriptRoot'; python -m uvicorn api.app.main:app --port 8000 --host 0.0.0.0"
Start-Process powershell -ArgumentList '-NoExit', '-Command', "Set-Location '$PSScriptRoot\web'; npm run dev"
Write-Host "API: http://localhost:8000/docs   App: http://localhost:3000"
