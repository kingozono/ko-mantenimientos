"""KO-SAT 1.2.1. Observador de metadatos con aviso por novedad de cada PR. Python 3.10+."""
import json, os, re, sys, urllib.request

REPO = "kingozono/ko-mantenimientos"
CI = ("guardia-datos", "pruebas-bd", "pruebas-app")
PREVIEW = "Cloudflare Pages"
YES = "Dictamen APROBABLE sobre el último commit"
EXEMPT = "Solo pantallas y textos: no necesita dictamen"

class Direct(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None

def get(path):
    token = os.environ["GH_TOKEN"]
    req = urllib.request.Request("https://api.github.com/repos/"+REPO+"/"+path,
        headers={"Authorization":"Bearer "+token, "Accept":"application/vnd.github+json",
                 "User-Agent":"ko-monitor"})
    with urllib.request.build_opener(Direct).open(req, timeout=15) as response:
        return json.load(response)

def pages(path, key=None):
    sep = "&" if "?" in path else "?"
    result = []
    for page in range(1, 31):
        data = get(f"{path}{sep}per_page=100&page={page}")
        rows = data[key] if key else data
        if not isinstance(rows, list):
            raise ValueError()
        result.extend(rows)
        if len(rows)<100:
            if key and len(result)!=data["total_count"]:
                raise ValueError()
            return result
    raise ValueError("Límite de paginación")

def evaluate(checks, statuses, migration):
    alerts = []
    for name in (*CI, PREVIEW):
        states = [r["conclusion"] if r["status"]=="completed" else "pending"
                  for r in checks if r["name"]==name]
        if name in statuses:
            states.append(statuses[name]["state"])
        if states != ["success"]:
            alerts.append(name+" "+("ausente" if not states else "ambiguo" if len(states)>1
                else "pendiente" if states==["pending"] else "sin superar"))
    d = statuses.get("dictamen", {})
    state = d.get("state")
    desc = d.get("description")
    if state!="success":
        alerts.append("dictamen "+{"failure":"negativo","pending":"pendiente"}.get(state,"sin verificar"))
    elif desc==EXEMPT and not migration:
        alerts.append("exención registrada")
    elif desc!=YES:
        alerts.append("dictamen incoherente o formato nuevo")
    elif not alerts:
        alerts.append("revisar autorización de integración"+(" y migración por separado" if migration else ""))
    return ", ".join(alerts)

def inspect(n):
    path = f"pulls/{n}"
    pr = get(path)
    sha = pr["head"]["sha"]
    if not re.fullmatch("[0-9a-f]{40}",sha):
        raise ValueError()
    if pr["state"]!="open" or pr["draft"] or pr["base"]["ref"]!="main":
        return "fuera de alcance"
    files = pages(path+"/files")
    if len(files)!=pr["changed_files"] or not files:
        raise ValueError()
    migration = any(f.get(k,"").startswith("supabase/migrations/") for f in files
                    for k in ("filename","previous_filename"))
    base = "commits/"+sha
    checks = pages(base+"/check-runs?filter=latest","check_runs")
    statuses = {}
    for row in pages(base+"/statuses"):  # GitHub devuelve primero el más reciente
        statuses.setdefault(row["context"],row)
    result = evaluate(checks,statuses,migration)
    end = get(path)
    if any(end[k]!=pr[k] for k in ("state","draft","updated_at")) or any(
        end[k]["sha"]!=pr[k]["sha"] for k in ("head","base")):
        raise ValueError()
    return sha[:10]+" · "+result

STATE_VERSION = 1

def load_state(directory):
    """Devuelve el estado anterior o None si no existe o no se puede leer (primera ejecución,
    caché perdida o fichero dañado). None significa «sin referencia»: no se inventa nada."""
    path = os.path.join(directory, "estado.json")
    try:
        with open(path, encoding="utf-8") as file:
            data = json.load(file)
    except (OSError, ValueError):
        return None
    return data["prs"] if valid_state(data) else None

def valid_state(data):
    """1.2.1 · Estructura completa: cualquier desviación invalida todo el estado (línea base segura)."""
    if not isinstance(data, dict) or data.get("version") != STATE_VERSION:
        return False
    prs = data.get("prs")
    if not isinstance(prs, dict):
        return False
    for n, item in prs.items():
        if not (isinstance(n, str) and n.isdigit() and isinstance(item, dict)
                and set(item) == {"sha", "incidencias"}
                and isinstance(item["sha"], str) and re.fullmatch("[0-9a-f]{10}", item["sha"])
                and isinstance(item["incidencias"], list) and item["incidencias"]
                and all(isinstance(x, str) and x for x in item["incidencias"])):
            return False
    return True

def save_state(directory, prs):
    os.makedirs(directory, exist_ok=True)
    path = os.path.join(directory, "estado.json")
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as file:
        json.dump({"version": STATE_VERSION, "prs": prs}, file, ensure_ascii=False, sort_keys=True)
    os.replace(tmp, path)

def compare(previous, current, failed=()):
    """Compara PR a PR. Devuelve (estado nuevo, novedades).
    Novedad relevante: PR nueva, SHA distinto o incidencias distintas en una PR que sigue abierta.
    No es novedad: una PR que desaparece (integrada o cerrada) ni una PR sin cambios.
    Una PR que no se pudo leer conserva su estado anterior y no genera novedad.
    Sin estado anterior (None) no hay referencia: todo cuenta como línea base."""
    new_state = {}
    news = []
    for n, item in current.items():
        new_state[n] = item
        old = None if previous is None else previous.get(n)
        if previous is None:
            news.append(f"#{n} · línea base")
        elif old is None:
            news.append(f"#{n} · nueva")
        elif old["sha"] != item["sha"]:
            news.append(f"#{n} · commit nuevo {item['sha']}")
        elif sorted(old["incidencias"]) != sorted(item["incidencias"]):
            news.append(f"#{n} · cambia: " + ", ".join(item["incidencias"]))
    for n in failed:
        if previous is not None and n in previous:
            new_state[n] = previous[n]
    return new_state, sorted(news)

def main():
    report = ["### KO-SAT · Seguimiento orientativo", "Solo PR abiertas a main fuera de borrador. Sin autorización automática.", ""]
    error = False
    inventory = False
    current, failed = {}, []
    try:
        ids = sorted({int(p["number"]) for p in pages("pulls?state=open&base=main") if not p["draft"]})
        inventory = True
        if not ids:
            report.append("Sin PR para revisar.")
        for n in ids:
            try:
                line = inspect(n)
            except Exception:
                line = "lectura incompleta o PR modificada. Repetir."
                error = True
                failed.append(str(n))
            else:
                if line != "fuera de alcance":
                    sha, result = line.split(" · ", 1)
                    current[str(n)] = {"sha": sha, "incidencias": result.split(", ")}
            report.append(f"- [#{n}](https://github.com/{REPO}/pull/{n}) · {line}")
    except Exception:
        error = True
        report.append("Inventario incompleto. Revisar acceso, cuota o red.")
    news, previous = [], None
    directory = os.getenv("KO_ESTADO_DIR")
    if directory and inventory:
        previous = load_state(directory)
        state, news = compare(previous, current, failed)
        save_state(directory, state)
        report += ["", "**Novedades desde la ejecución anterior:** " + ("; ".join(news) if news else "ninguna")]
        if previous is None:
            report.append("Sin estado anterior (primera ejecución o caché perdida): se toma como línea base.")
    output = "\n".join(report)
    print(output)
    if os.getenv("GITHUB_STEP_SUMMARY"):
        with open(os.environ["GITHUB_STEP_SUMMARY"],"a",encoding="utf-8") as file:
            print(output,file=file)
    if os.getenv("GITHUB_OUTPUT"):
        with open(os.environ["GITHUB_OUTPUT"],"a",encoding="utf-8") as file:
            print("novedad=" + ("true" if news else "false"), file=file)
            print("linea_base=" + ("true" if directory and inventory and previous is None else "false"), file=file)
    return 2 if error else 0

if __name__=="__main__":
    sys.exit(main())
