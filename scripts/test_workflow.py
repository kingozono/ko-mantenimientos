"""1.2 · Comprobaciones del flujo de GitHub Actions (sin ejecutarlo)."""
import os, re, shutil, subprocess, unittest

RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FLUJO = os.path.join(RAIZ, ".github", "workflows", "ko-monitor.yml")

try:
    import yaml
except ImportError:
    yaml = None

def cargar():
    with open(FLUJO, encoding="utf-8") as f:
        data = yaml.safe_load(f)
    data["on"] = data.pop(True, data.get("on"))  # PyYAML lee «on» como True
    return data

@unittest.skipIf(yaml is None, "PyYAML no instalado")
class Flujo(unittest.TestCase):
    def setUp(self):
        self.d = cargar()
    def test_permisos_solo_lectura(self):
        self.assertEqual(set(self.d["permissions"].values()), {"read"})
    def test_horario_madrid(self):
        s = self.d["on"]["schedule"][0]
        self.assertEqual(s["timezone"], "Europe/Madrid")
        self.assertEqual(s["cron"], "47 8,10,12,14 * * 1-5")
    def test_sin_runner_en_env_de_trabajo(self):
        for job in self.d["jobs"].values():
            for v in (job.get("env") or {}).values():
                self.assertNotIn("runner.", str(v))
    def test_acciones_fijadas_a_sha(self):
        for job in self.d["jobs"].values():
            for step in job.get("steps", []):
                if "uses" in step:
                    self.assertRegex(step["uses"], r"@[0-9a-f]{40}$")
    def test_clave_de_cache_por_intento(self):
        steps = self.d["jobs"]["observar"]["steps"]
        keys = [s["with"]["key"] for s in steps if "uses" in s]
        self.assertTrue(keys and all("run_attempt" in k for k in keys))
    def test_aviso_separado_del_error_tecnico(self):
        aviso = self.d["jobs"]["AVISO-novedades"]
        self.assertEqual(aviso["needs"], "observar")
        self.assertIn("aviso == 'true'", aviso["if"])
    def test_aviso_exige_persistencia(self):
        obs = self.d["jobs"]["observar"]
        ids = {s.get("id"): s for s in obs["steps"]}
        self.assertTrue(ids["persistencia"]["with"]["lookup-only"])
        self.assertEqual(ids["persistencia"]["with"]["key"], next(s["with"]["key"] for s in obs["steps"] if s.get("name","").startswith("Guardar")))
        self.assertIn("steps.persistencia.outputs.cache-hit", ids["decidir"]["env"]["GUARDADO"])
        self.assertIn("aviso=false", ids["decidir"]["run"])
        self.assertEqual(obs["outputs"]["aviso"], "${{ steps.decidir.outputs.aviso }}")
    def test_decision_simulada(self):
        import subprocess, tempfile
        run = {s.get("id"): s for s in self.d["jobs"]["observar"]["steps"]}["decidir"]["run"]
        casos = [("true", "true", "aviso=true"), ("true", "", "aviso=false"),
                 ("true", "false", "aviso=false"), ("false", "true", "aviso=false")]
        for novedad, guardado, esperado in casos:
            with tempfile.TemporaryDirectory() as d:
                env = {"PATH": "/usr/bin:/bin", "NOVEDAD": novedad, "LINEA_BASE": "false", "GUARDADO": guardado,
                       "GITHUB_OUTPUT": d + "/o", "GITHUB_STEP_SUMMARY": d + "/s"}
                subprocess.run(["bash", "-c", run], env=env, check=True, capture_output=True)
                with open(d + "/o") as f:
                    self.assertEqual(f.read().strip(), esperado, (novedad, guardado))
    def test_sin_ejecuciones_simultaneas(self):
        self.assertFalse(self.d["concurrency"]["cancel-in-progress"])
    def test_sin_secretos(self):
        with open(FLUJO, encoding="utf-8") as f:
            self.assertNotIn("secrets.", f.read())

@unittest.skipIf(shutil.which("actionlint") is None, "actionlint no instalado")
class Actionlint(unittest.TestCase):
    def test_sintaxis_actions(self):
        r = subprocess.run(["actionlint", FLUJO], capture_output=True, text=True)
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)

if __name__ == "__main__":
    unittest.main()
