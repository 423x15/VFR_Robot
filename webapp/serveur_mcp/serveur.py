"""Serveur MCP (stdio) : enveloppe FastMCP mince au-dessus de `outils.py`. Aucun outil ne touche au matériel."""
# Pas de « from __future__ import annotations » ici : FastMCP inspecte les annotations des outils et exige de vraies classes.
import logging
import sys
from pathlib import Path

from mcp.server.fastmcp import FastMCP, Image

from serveur_mcp import images, index, outils, pieces, repetition, texte, transformation
from serveur_mcp.erreurs import ErreurMCP
from services import config, recettes

INSTRUCTIONS = (
    "Tools to build and search dispensing recipes (simulation only: nothing here can move the robot or run the dispenser; "
    "the operator opens the recipe in the web app and runs it). Build a recipe step by step: creer_recette, then "
    "ajouter_element for each shape, then verifier_recette. Call decrire_format_recette first if unsure about shapes and "
    "flow profiles. To repeat a pattern (the same bead on several parts, a row or a grid of identical shapes), draw it once and call repeter. To move, enlarge, shrink or centre what is already drawn, call transformer_dessin instead of redrawing. For any lettering (a name, a slogan, a number) call ajouter_texte: never draw letters with polylines. To fill an area (glue area, potting), draw its outline as a closed shape then call remplir_forme: never "
    "fake a fill with a spiral. When the request is about a real object (a phone, a housing, a lid), also make the part to 3D print: "
    "creer_piece, creer_recette, placer_piece, then ajouter_cordon_sur_piece (or ajouter_element for free paths), then "
    "verifier_recette; give the user the path of the STL file to print. A simple recognisable mock-up is enough. "
    "To draw from a picture (a drawing or logo found on the web, or the user's photo of a circuit board or other part): get "
    "the file (download it yourself to a temporary folder: these tools have no network access) and call importer_image. "
    "For a photo of a real object, ask its width and height in mm if unknown, zoom on its corners with "
    "apercu_recette(zone=...), then call redresser_image so that millimetres on screen are millimetres on the object. "
    "NEVER read coordinates from the full view: split the work into areas and zoom on each one with apercu_recette(zone=...) "
    "(a zone 15 to 40 mm wide) before placing anything there. For repeated features (a row of pads or screws), measure the "
    "first and last ones zoomed, then space the others and check them. Draw with ajouter_element (point, or polyligne), "
    "then zoom on each area again, compare, fix what is off with modifier_element or retirer_element, and finish with "
    "verifier_recette. Prefer a few long continuous paths, closed where the edge is closed, to many tiny segments. Always write descriptions WITHOUT any customer name. To answer 'have we already done something like "
    "this?', use chercher_recettes_proches and only offer the public videos it returns."
)


def contexte_par_defaut() -> outils.Contexte:
    dossier = recettes.DOSSIER
    fichier = dossier.parent / "index-recettes" / "vecteurs.json"
    embedder = index.EmbedderParesseux(index.MODELE_DEFAUT, index.embedder_fastembed)
    return outils.Contexte(dossier=dossier, lire_config=config.read_config, index=index.Index(dossier, fichier, embedder),
                           dossier_pieces=dossier.parent / "pieces", dossier_impression=Path.home() / "Downloads" / "VFR parts",
                           dossier_images=dossier.parent / "images")


def construire_serveur(ctx: outils.Contexte) -> FastMCP:
    mcp = FastMCP("vfr-recettes", instructions=INSTRUCTIONS)

    @mcp.tool()
    def lister_recettes() -> dict:
        """List the saved recipes (id, name, application, product, status, number of elements and videos)."""
        return outils.lister_recettes(ctx)

    @mcp.tool()
    def lire_recette(id_: str) -> dict:
        """Read a full recipe by id."""
        return outils.lire_recette(ctx, id_)

    @mcp.tool()
    def creer_recette(nom: str, materiau: str = "", reglages: dict | None = None, description: str = "",
                      application: str = "", produit: str = "", diametre_cordon_mm: float | None = None,
                      tags: list[str] | None = None) -> dict:
        """Create an empty recipe (add shapes with ajouter_element). `description` must be anonymized: say what the test
        shows, never for whom (no customer name, also not in `nom`). Settings default to the bench configuration."""
        return outils.creer_recette(ctx, nom, materiau, reglages, description, application, produit, diametre_cordon_mm, tags)

    @mcp.tool()
    def modifier_recette(id_: str, champs: dict) -> dict:
        """Change recipe fields (nom, materiau, reglages (merged), description, application, produit, diametre_cordon_mm,
        tags). Saving clears the 'tested on the real robot' status."""
        return outils.modifier_recette(ctx, id_, champs)

    @mcp.tool()
    def ajouter_element(id_: str, forme: str, params: dict, profil: dict | None = None,
                        vitesse_mm_s: float | None = None, hauteur_mm: float | None = None,
                        recouvrement_mm: float | None = None) -> dict:
        """Add one shape to a recipe: forme is ligne, rectangle, cercle, spirale, sinusoide, polyligne or point (see
        decrire_format_recette for params). Optional flow `profil`, e.g. {"type":"sinus","min_v":2,"max_v":6,"periode_mm":10}.
        Closed shapes overlap their start automatically (flow ramps up then down); `recouvrement_mm` sets that length
        (0 = off)."""
        return outils.ajouter_element(ctx, id_, forme, params, profil, vitesse_mm_s, hauteur_mm, recouvrement_mm)

    @mcp.tool()
    def ajouter_texte(id_: str, message: str, hauteur_mm: float = 30, u: float | None = None, v: float | None = None,
                      profil: dict | None = None) -> dict:
        """Write a message on a recipe with the Workshop's Text tool: single-stroke capital letters (lowercase becomes
        capitals, accents are dropped; letters, digits and . , ! ? : - ' + / ( ) only; other characters are removed and
        listed in `inconnus`). One bead per stroke, one dot where a letter has one. `hauteur_mm` = height of the capitals
        (5 to 200, default 30), `u`, `v` = centre of the whole text on the table (default: centre of the table), `\\n` starts
        a new line, 80 characters at most. Refused if it does not fit the table. Use this for any lettering instead of
        drawing letters yourself. Optional flow `profil` for every stroke."""
        return texte.ajouter_texte(ctx, id_, message, hauteur_mm, u, v, profil)

    @mcp.tool()
    def transformer_dessin(id_: str, decalage_u: float = 0, decalage_v: float = 0, echelle: float = 1,
                           centrer: bool = False, elements: list[str] | None = None) -> dict:
        """Move, scale or centre a drawing without redrawing it: all of it (the background picture follows) or only the
        listed element ids. `echelle` (0.05 to 20) scales around the centre of what is moved, then `decalage_u` (to the right)
        and `decalage_v` (toward the operator) shift it in mm; or `centrer=true` puts it at the centre of the table (not
        together with a shift). No rotation. Refused, nothing changed, if the result would go outside the table. Not for
        a recipe with a part: use placer_piece. Bead widths, flow and speeds are unchanged: only the geometry moves."""
        return transformation.transformer_dessin(ctx, id_, decalage_u, decalage_v, echelle, centrer, elements)

    @mcp.tool()
    def repeter(id_: str, elements: list[str] | None = None, colonnes: int = 1, lignes: int = 1, pas_u_mm: float = 0,
                pas_v_mm: float = 0) -> dict:
        """Repeat a pattern on a grid: copies the listed element ids (the whole drawing if omitted) into `colonnes` columns
        and `lignes` rows. The original stays where it is; copies are shifted by multiples of `pas_u_mm` (to the right) and
        `pas_v_mm` (toward the operator), negative steps allowed but at least 0.5 mm. Use it for the same bead on several
        parts or a row of identical shapes instead of adding each one. Copies are appended after ALL existing elements, in
        recipe order, row by row. Refused, nothing changed, if a copy would go outside the (calibrated) table, land inside
        a filled shape, or if the recipe would exceed 500 elements. Not for a recipe with a part."""
        return repetition.repeter(ctx, id_, elements, colonnes, lignes, pas_u_mm, pas_v_mm)

    @mcp.tool()
    def modifier_element(id_: str, element_id: str, champs: dict) -> dict:
        """Change an element: profil, vitesse_mm_s, hauteur_mm, recouvrement_mm (seam overlap of a closed shape, null =
        automatic), or new params (the path is regenerated)."""
        return outils.modifier_element(ctx, id_, element_id, champs)

    @mcp.tool()
    def retirer_element(id_: str, element_id: str) -> dict:
        """Remove one shape or dot from a recipe (element ids are given by lire_recette). The recipe itself is kept."""
        return outils.retirer_element(ctx, id_, element_id)

    @mcp.tool()
    def remplir_forme(id_: str, element_id: str, actif: bool = True, ecart_mm: float | None = None,
                      angle_deg: float | None = None, contour: bool | None = None) -> dict:
        """Fill a closed shape with parallel lines (the Workshop's Fill option): use it for any area to be covered
        (glue area, potting) instead of drawing a spiral or a zigzag. Works on cercle, rectangle, a closed polyligne, or an
        "outline" bead on a part. `ecart_mm` line spacing 1-20 (default 2), `angle_deg` line direction, `contour` draws the
        outline first (default true). A closed shape inside it is a hole, unless it is filled too. actif=false removes the fill."""
        return outils.remplir_forme(ctx, id_, element_id, actif, ecart_mm, angle_deg, contour)

    @mcp.tool(structured_output=False)
    def importer_image(id_: str, fichier: str, u: float | None = None, v: float | None = None,
                       largeur_mm: float | None = None):
        """Put a picture on the table of a recipe, to trace beads over it. `fichier` is the path of a PNG, JPEG or WebP file
        on this computer (download it first: this tool has no network access). `u`, `v` centre of the picture (default:
        centre of the table), `largeur_mm` its width (default 100, shrunk to fit the table). One picture per recipe: calling
        it again replaces or moves it. Returns the picture with a grid in table millimetres: it is an overview, zoom with
        apercu_recette(zone=...) before reading coordinates."""
        resume, png = images.importer_image(ctx, id_, fichier, u, v, largeur_mm)
        return [resume, Image(data=png, format="png")]

    @mcp.tool(structured_output=False)
    def apercu_recette(id_: str, zone: list[float] | None = None):
        """Look at a recipe: top view of the table with a millimetre grid, the background picture, every bead and dot with
        its element id, and anything outside the table in red. `zone` = [u_min, v_min, u_max, v_max] in mm zooms on that
        part with the picture at full contrast: use it to read coordinates precisely (15 to 40 mm wide works well) and to
        check what you drew. Without it, the whole table with the picture faded. It does not show the glue width or the
        fill lines."""
        resume, png = images.apercu_recette(ctx, id_, zone)
        return [resume, Image(data=png, format="png")]

    @mcp.tool(structured_output=False)
    def redresser_image(id_: str, coins: list[list[float]], largeur_mm: float, hauteur_mm: float,
                        u: float | None = None, v: float | None = None):
        """Straighten the photo of a flat object (circuit board, plate, lid) and set it to its real size, so that beads land
        in the right place on the real part. `coins` = the 4 corners of the object as [u, v] read on the current picture
        (zoom on each one first), clockwise: top-left, top-right, bottom-right, bottom-left. `largeur_mm`, `hauteur_mm` =
        real dimensions of the object (ask the user: never guess them). `u`, `v` = where its centre goes on the table
        (default: centre). The picture is cropped to the object. Do this before drawing. Check on the returned view that the
        object is the right way up and not stretched."""
        resume, png = images.redresser_image(ctx, id_, coins, largeur_mm, hauteur_mm, u, v)
        return [resume, Image(data=png, format="png")]

    @mcp.tool()
    def creer_piece(nom: str, formes: list[dict]) -> dict:
        """Create a part to 3D print (STL) by adding and cutting simple shapes, applied in order. Each shape:
        {"type": "boite"|"cylindre"|"extrusion", "operation": "ajouter" (add, default)|"retirer" (cut), "z_bas_mm", "hauteur_mm"};
        boite: "centre" [u, v], "largeur_mm", "profondeur_mm", optional "rayon_coin_mm"; cylindre: "centre", "rayon_mm";
        extrusion: "points" [[u, v], ...]. Optional "paroi_mm" on boite/cylindre makes a ring (a groove when cut, a collar
        when added). u right, v toward the operator, z up, the part rests on z = 0. `nom` becomes the file name: never a
        customer name. Returns the part id, the STL file to print and its usable faces."""
        return pieces.creer_piece(ctx, nom, formes)

    @mcp.tool()
    def placer_piece(id_: str, id_piece: str, u: float | None = None, v: float | None = None, angle_deg: float = 0.0) -> dict:
        """Put a part on the table of a recipe (centre of the table by default; angle clockwise in degrees). Calling it again moves the part, and the elements
        lying on it move with it. Returns the
        faces with their centre in table coordinates, to be used by ajouter_cordon_sur_piece and ajouter_element."""
        return pieces.placer_piece(ctx, id_, id_piece, u, v, angle_deg)

    @mcp.tool()
    def ajouter_cordon_sur_piece(id_: str, face: int, operation: str = "outline", retrait_mm: float = 0.0,
                                 profil: dict | None = None) -> dict:
        """Add a bead on a face of the recipe's part: operation "outline" follows the edge of the face, `retrait_mm` inward;
        "centerline" follows the middle of a groove or rim (ring face). The height follows the part automatically."""
        return pieces.ajouter_cordon_sur_piece(ctx, id_, face, operation, retrait_mm, profil)

    @mcp.tool()
    def ajouter_video(id_: str, url: str, visibilite: str, note: str = "") -> dict:
        """Attach a video link. visibilite 'publique' = generic public video (may be sent to other customers); 'client' =
        recorded on a customer's own part (private, never to be sent to anyone else)."""
        return outils.ajouter_video(ctx, id_, url, visibilite, note)

    @mcp.tool()
    def verifier_recette(id_: str) -> dict:
        """Check a recipe without running anything: table limits, 0-10 V flows, speeds, estimated duration, flow feasibility."""
        return outils.verifier_recette(ctx, id_)

    @mcp.tool()
    def estimer_tension(diametre_mm: float, vitesse_mm_s: float) -> dict:
        """APPROXIMATE flow voltage for a round bead (linear model, to be tuned on the bench). Needs the dispenser's
        maximum flow in the configuration."""
        return outils.estimer_tension(ctx, diametre_mm, vitesse_mm_s)

    @mcp.tool()
    def chercher_recettes_proches(demande: str, n: int = 3) -> dict:
        """Find the closest saved recipes to an ANONYMIZED description of a customer request. Returns public videos that
        can be sent, and only the count of private customer videos (never send those)."""
        return outils.chercher_recettes_proches(ctx, demande, n)

    @mcp.tool()
    def decrire_format_recette() -> dict:
        """Describe the shapes, parameters, flow profiles and limits accepted by the recipe tools."""
        return outils.decrire_format_recette()

    return mcp


def main() -> None:
    logging.basicConfig(stream=sys.stderr, level=logging.WARNING)        # stdout est réservé au protocole MCP
    construire_serveur(contexte_par_defaut()).run(transport="stdio")
