@echo off
REM Inicia un servidor HTTP local y abre el juego en el navegador (sin npm). Requiere Python 3.
REM Cierra esta ventana para detener el servidor.
cd /d "%~dp0"
echo Servidor en http://localhost:8000/  (Ctrl+C para detenerlo)
start "" http://localhost:8000/
python -m http.server 8000
