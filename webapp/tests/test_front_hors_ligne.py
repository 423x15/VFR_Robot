"""Le nouveau front doit fonctionner sans internet (salon) : aucune ressource externe, polices embarquées, 2 thèmes."""
import re
from pathlib import Path

FRONT = Path(__file__).parent.parent / "front"
CSS = FRONT / "public" / "css"
VARIABLES = ["bg", "surface", "surface-alt", "border", "border-strong", "text", "text-2", "text-muted", "accent",
             "accent-hover", "accent-text", "accent-soft", "focus", "ok-bg", "ok-tx", "warn-bg", "warn-tx",
             "err-bg", "err-tx", "ch-bg", "ch-bg2", "ch-tx", "ch-mut", "ch-line", "ch-hover"]


def _fichiers_du_front():
    for ext in ("html", "css", "js", "mjs"):
        for f in FRONT.rglob(f"*.{ext}"):
            if "tests" not in f.relative_to(FRONT).parts:
                yield f


def test_aucune_ressource_externe():
    motif = re.compile(r"https?://|googleapis|cdn\.", re.I)
    for f in _fichiers_du_front():
        for n, ligne in enumerate(f.read_text(encoding="utf-8").splitlines(), 1):
            # Exceptions : la mention de licence des polices, et l'identifiant d'espace de noms SVG (jamais téléchargé).
            if motif.search(ligne) and "SIL Open Font License" not in ligne and "www.w3.org/2000/svg" not in ligne:
                raise AssertionError(f"ressource externe dans {f.relative_to(FRONT)}:{n} : {ligne.strip()}")


def test_polices_embarquees():
    refs = []
    for f in CSS.glob("*.css"):
        refs += [(f, m) for m in re.findall(r"url\(['\"]?([^)'\"]+\.woff2)", f.read_text(encoding="utf-8"))]
    assert refs, "aucun @font-face woff2 trouvé"
    for f, ref in refs:
        assert (f.parent / ref).resolve().exists(), f"police manquante : {ref} (référencée par {f.name})"


def test_deux_themes_definis():
    css = (CSS / "tokens.css").read_text(encoding="utf-8")
    for theme in ("light", "dark"):
        m = re.search(r"\[data-theme=%s\]\s*\{(.*?)\}" % theme, css, re.S)
        assert m, f"bloc [data-theme={theme}] absent"
        for v in VARIABLES:
            assert f"--{v}:" in m.group(1), f"--{v} non défini dans le thème {theme}"
