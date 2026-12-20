"""Modo local opcional. No modifica la configuración de Windows."""
import contextlib, ctypes, io, os
from pathlib import Path
import ko_monitor

def notify(path, report, show):
    if path.exists() and path.read_text(encoding="utf-8")==report:
        return False
    if not show(report):
        raise RuntimeError("Aviso no entregado")
    tmp = path.with_suffix(".tmp")
    tmp.write_text(report,encoding="utf-8")
    tmp.replace(path)
    return True

def main():
    directory = Path(os.environ["LOCALAPPDATA"])/"KO-SAT-monitor"
    directory.mkdir(exist_ok=True)
    with contextlib.redirect_stdout(io.StringIO()) as out:
        code = ko_monitor.main()
    def show(msg):
        return ctypes.windll.user32.MessageBoxW(0,msg,"KO-SAT · Cambios en GitHub",64)
    notify(directory/"ultimo.txt",out.getvalue(),show)
    return code

if __name__=="__main__":
    raise SystemExit(main())
