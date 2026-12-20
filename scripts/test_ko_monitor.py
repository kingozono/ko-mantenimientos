import unittest, io, contextlib
from unittest.mock import patch
import ko_monitor as m

class Test(unittest.TestCase):
    def setUp(self):
        self.c=[dict(name=n,status="completed",conclusion="success") for n in (*m.CI,m.PREVIEW)]
        self.s={"dictamen":dict(state="success",description=m.YES)}
    def result(self,migration=False):
        return m.evaluate(self.c,self.s,migration)
    def test_normal(self):
        self.assertIn("integración", self.result())
    def test_migration(self):
        self.assertIn("por separado",self.result(True))
    def test_exempt(self):
        self.s["dictamen"]["description"]=m.EXEMPT
        self.assertIn("exención",self.result())
        self.assertIn("incoherente",self.result(True))
    def test_missing(self):
        self.s.clear()
        self.assertIn("sin verificar",self.result())
    def test_fail(self):
        self.s["dictamen"]["state"]="failure"
        self.assertIn("negativo",self.result())
    def test_pending(self):
        self.s["dictamen"]["state"]="pending"
        self.assertIn("pendiente",self.result())
    def test_preview(self):
        self.c.pop()
        self.assertIn("ausente",self.result())
    def test_duplicate(self):
        self.c.append(self.c[0])
        self.assertIn("ambiguo",self.result())
    def test_skip(self):
        self.c[0]["conclusion"]="skipped"
        self.assertNotIn("autorización",self.result(True))
    def test_pagination(self):
        with patch.object(m,"get",side_effect=[[1]*100,[2]]):
            self.assertEqual(len(m.pages("pulls")),101)
    def test_network(self):
        with patch.object(m,"get",side_effect=TimeoutError("secret")),contextlib.redirect_stdout(io.StringIO()) as out:
            self.assertEqual(m.main(),2)
            self.assertNotIn("secret",out.getvalue())
    def test_draft(self):
        with patch.object(m,"get",return_value=[dict(draft=True)]),contextlib.redirect_stdout(io.StringIO()):
            self.assertEqual(m.main(),0)
    def scenario(self,changed):
        p=dict(head=dict(sha="a"*40),base=dict(ref="main",sha="b"*40),draft=False,state="open",updated_at="1",changed_files=1)
        end=dict(p,head=dict(sha="c"*40)) if changed else p
        data=[p,[dict(filename="supabase/migrations/test.sql")],dict(check_runs=self.c,total_count=4),
              [dict(context="dictamen",**self.s["dictamen"]),dict(context="dictamen",state="failure")],end]
        with patch.object(m,"get",side_effect=data):
            return m.inspect(1)
    def test_changed(self):
        self.assertRaises(ValueError,self.scenario,True)
    def test_latest(self):
        self.assertIn("por separado",self.scenario(False))

class Novedad(unittest.TestCase):
    """1.2 · Novedad relevante PR a PR."""
    A = {"sha": "aaaaaaaaaa", "incidencias": ["dictamen pendiente"]}
    B = {"sha": "bbbbbbbbbb", "incidencias": ["pruebas-bd sin superar"]}
    def test_sin_estado_es_linea_base(self):
        state, news = m.compare(None, {"1": self.A})
        self.assertEqual(news, ["#1 · línea base"])
        self.assertEqual(state, {"1": self.A})
    def test_sin_cambios_no_avisa(self):
        self.assertEqual(m.compare({"1": self.A, "2": self.B}, {"2": self.B, "1": self.A})[1], [])
    def test_pr_desaparece_no_avisa(self):
        state, news = m.compare({"1": self.A, "2": self.B}, {"2": self.B})
        self.assertEqual(news, [])
        self.assertEqual(state, {"2": self.B})
    def test_pr_nueva_avisa_solo_esa(self):
        self.assertEqual(m.compare({"1": self.A}, {"1": self.A, "3": self.B})[1], ["#3 · nueva"])
    def test_commit_nuevo(self):
        nuevo = dict(self.A, sha="cccccccccc")
        self.assertEqual(m.compare({"1": self.A}, {"1": nuevo})[1], ["#1 · commit nuevo cccccccccc"])
    def test_cambian_incidencias(self):
        nuevo = dict(self.A, incidencias=["dictamen negativo"])
        self.assertEqual(m.compare({"1": self.A}, {"1": nuevo})[1], ["#1 · cambia: dictamen negativo"])
    def test_orden_de_incidencias_no_es_novedad(self):
        x = {"sha": "a"*10, "incidencias": ["x", "y"]}
        y = {"sha": "a"*10, "incidencias": ["y", "x"]}
        self.assertEqual(m.compare({"1": x}, {"1": y})[1], [])
    def test_pr_no_leida_conserva_estado_y_no_avisa(self):
        state, news = m.compare({"1": self.A, "2": self.B}, {"2": self.B}, failed=["1"])
        self.assertEqual(news, [])
        self.assertEqual(state, {"1": self.A, "2": self.B})
    def test_cache_perdida_o_danada(self):
        import os
        from tempfile import TemporaryDirectory
        with TemporaryDirectory() as d:
            self.assertIsNone(m.load_state(d))
            with open(os.path.join(d, "estado.json"), "w") as f:
                f.write("{no es json")
            self.assertIsNone(m.load_state(d))
            with open(os.path.join(d, "estado.json"), "w") as f:
                f.write('{"version": 99, "prs": {}}')
            self.assertIsNone(m.load_state(d))
    def test_estructuras_invalidas_son_linea_base(self):
        """1.2.1 · Casos reproducidos por la auditoría de ChatGPT y variantes."""
        import json, os
        from tempfile import TemporaryDirectory
        malos = [[], "texto", 7, None, {}, {"version": 1}, {"version": 1, "prs": []},
                 {"version": 1, "prs": {"1": {}}},
                 {"version": 1, "prs": {"1": {"sha": "aaaaaaaaaa"}}},
                 {"version": 1, "prs": {"1": {"sha": "zz", "incidencias": ["x"]}}},
                 {"version": 1, "prs": {"1": {"sha": "aaaaaaaaaa", "incidencias": "x"}}},
                 {"version": 1, "prs": {"1": {"sha": "aaaaaaaaaa", "incidencias": []}}},
                 {"version": 1, "prs": {"1": {"sha": "aaaaaaaaaa", "incidencias": [3]}}},
                 {"version": 1, "prs": {"x": {"sha": "aaaaaaaaaa", "incidencias": ["x"]}}},
                 {"version": 1, "prs": {"1": {"sha": "aaaaaaaaaa", "incidencias": ["x"], "otra": 1}}}]
        for malo in malos:
            with TemporaryDirectory() as d:
                with open(os.path.join(d, "estado.json"), "w") as f:
                    json.dump(malo, f)
                self.assertIsNone(m.load_state(d), malo)
                state, news = m.compare(m.load_state(d), {"1": self.A})
                self.assertEqual(news, ["#1 · línea base"])
    def test_main_estado_danado_reconstruye(self):
        import os
        from tempfile import TemporaryDirectory
        with TemporaryDirectory() as d:
            out = os.path.join(d, "out.txt")
            with open(os.path.join(d, "estado.json"), "w") as f:
                f.write('{"version":1,"prs":{"1":{}}}')
            listado = [dict(number=7, draft=False)]
            with patch.object(m, "inspect", return_value="aaaaaaaaaa · dictamen pendiente"):
                self.assertEqual(self._run(d, [listado], out), (0, "novedad=true"))
            with open(out) as f:
                self.assertIn("linea_base=true", f.read())
            self.assertEqual(m.load_state(d), {"7": {"sha": "aaaaaaaaaa", "incidencias": ["dictamen pendiente"]}})
    def test_guardar_y_recuperar(self):
        from tempfile import TemporaryDirectory
        with TemporaryDirectory() as d:
            m.save_state(d, {"1": self.A})
            self.assertEqual(m.load_state(d), {"1": self.A})
    def test_error_de_inventario_no_toca_estado(self):
        import os
        from tempfile import TemporaryDirectory
        with TemporaryDirectory() as d, patch.dict(os.environ, {"KO_ESTADO_DIR": d}), \
             patch.object(m, "get", side_effect=TimeoutError()), contextlib.redirect_stdout(io.StringIO()):
            self.assertEqual(m.main(), 2)
            self.assertFalse(os.path.exists(os.path.join(d, "estado.json")))
    def _run(self, d, get, out):
        import os
        env = {"KO_ESTADO_DIR": d, "GITHUB_OUTPUT": out}
        with patch.dict(os.environ, env), patch.object(m, "get", side_effect=get), \
             contextlib.redirect_stdout(io.StringIO()):
            code = m.main()
        with open(out, encoding="utf-8") as f:
            lines = f.read().strip().splitlines()
        flag = [l for l in lines if l.startswith("novedad=")][-1]
        return code, flag
    def test_main_primera_vez_y_repeticion(self):
        import os
        from tempfile import TemporaryDirectory
        with TemporaryDirectory() as d:
            out = os.path.join(d, "out.txt")
            listado = [dict(number=7, draft=False)]
            with patch.object(m, "inspect", return_value="aaaaaaaaaa · dictamen pendiente"):
                self.assertEqual(self._run(d, [listado], out), (0, "novedad=true"))
                self.assertEqual(self._run(d, [listado], out), (0, "novedad=false"))
    def test_main_lectura_parcial(self):
        import os
        from tempfile import TemporaryDirectory
        with TemporaryDirectory() as d:
            out = os.path.join(d, "out.txt")
            m.save_state(d, {"7": {"sha": "aaaaaaaaaa", "incidencias": ["dictamen pendiente"]}})
            listado = [dict(number=7, draft=False)]
            with patch.object(m, "inspect", side_effect=ValueError()):
                self.assertEqual(self._run(d, [listado], out), (2, "novedad=false"))
            self.assertIn("7", m.load_state(d))

class Alerts(unittest.TestCase):
    def test_change_only(self):
        from aviso_windows import notify
        from pathlib import Path
        from tempfile import TemporaryDirectory
        with TemporaryDirectory() as d:
            p=Path(d)/"ultimo.txt"
            self.assertTrue(notify(p,"a",bool))
            self.assertFalse(notify(p,"a",bool))
            self.assertTrue(notify(p,"b",bool))
            self.assertRaises(RuntimeError,notify,p,"c",lambda msg:False)
            self.assertEqual(p.read_text(),"b")
