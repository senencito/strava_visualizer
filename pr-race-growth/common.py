"""Shared normalization helpers for the PR race dataset."""
import re
import unicodedata

MUNICIPIOS = """Adjuntas Aguada Aguadilla Aguas_Buenas Aibonito Añasco Arecibo Arroyo Barceloneta Barranquitas
Bayamón Cabo_Rojo Caguas Camuy Canóvanas Carolina Cataño Cayey Ceiba Ciales Cidra Coamo Comerío Corozal
Culebra Dorado Fajardo Florida Guánica Guayama Guayanilla Guaynabo Gurabo Hatillo Hormigueros Humacao
Isabela Jayuya Juana_Díaz Juncos Lajas Lares Las_Marías Las_Piedras Loíza Luquillo Manatí Maricao Maunabo
Mayagüez Moca Morovis Naguabo Naranjito Orocovis Patillas Peñuelas Ponce Quebradillas Rincón Río_Grande
Sabana_Grande Salinas San_Germán San_Juan San_Lorenzo San_Sebastián Santa_Isabel Toa_Alta Toa_Baja
Trujillo_Alto Utuado Vega_Alta Vega_Baja Vieques Villalba Yabucoa Yauco""".split()
MUNICIPIOS = [m.replace("_", " ") for m in MUNICIPIOS]


def strip(s):
    s = unicodedata.normalize("NFKD", s or "").encode("ascii", "ignore").decode()
    return re.sub(r"\s+", " ", re.sub(r"[^a-z0-9 ]+", " ", s.lower())).strip()


_MKEY = {strip(m): m for m in MUNICIPIOS}
# neighborhoods / venues / typos -> municipality
ALIASES = {
    "rio piedras": "San Juan", "hato rey": "San Juan", "condado": "San Juan", "santurce": "San Juan",
    "old san juan": "San Juan", "viejo san juan": "San Juan", "distrito de convenciones": "San Juan",
    "distrito t mobile": "San Juan", "el capitolio": "San Juan", "isla verde": "Carolina",
    "castaner": "Lares", "jajome": "Cayey", "villaba": "Villalba", "junco": "Juncos",
    "aguadila": "Aguadilla", "catano": "Cataño", "albergue olimpico": "Salinas", "boqueron": "Cabo Rojo",
    "piñones": "Loíza", "pinones": "Loíza", "mayaguez": "Mayagüez", "bayamon": "Bayamón", "monagas": "Bayamón", "cupey": "San Juan",
    "la perla": "San Juan", "guaynobo": "Guaynabo", "larcoop": "Lares", "salina": "Salinas", "triujillo alto": "Trujillo Alto", "caborojo": "Cabo Rojo", "trujiilo alto": "Trujillo Alto", "toabaja": "Toa Baja", "joyuda": "Cabo Rojo", "cabor rojo": "Cabo Rojo", "guyama": "Guayama", "levittown": "Toa Baja", "adjubntas": "Adjuntas", "latcoopp": "Lares",
}


def municipio(*texts):
    """Find a PR municipality in any of the given location/name strings."""
    for t in texts:
        st = " " + strip(t) + " "
        if not st.strip():
            continue
        for k in sorted(ALIASES, key=len, reverse=True):
            if f" {strip(k)} " in st:
                return ALIASES[k]
        for k in sorted(_MKEY, key=len, reverse=True):
            if f" {k} " in st:
                return _MKEY[k]
    return None


def sport_of(name, source_type=None):
    n = strip(name)
    if re.search(r"\b(virtual)\b", n):
        pass  # virtual flag handled separately; sport still inferred below
    if re.search(r"\b(dualo|duathlon|duatlon|dualo)\b", n) and not re.search(r"tri", n):
        return "Duathlon"
    if re.search(r"\b(tri|trialo|triathlon|triatlon|tri kids|trikids)\b|tri lola|tri san juan|tri cata", n):
        return "Triathlon"
    if re.search(r"\b(paddle|paddleboard|sup|kayak|canoa)\b", n):
        return "Paddle"
    if re.search(r"\b(nado|swim|aguas abiertas|open water|cruce)\b", n):
        return "Swim"
    if re.search(r"\b(gran fondo|ciclismo|cycling|bicicletada|mtb|criterium|ruta|clasica|contra reloj|vuelta|punto a punto)\b", n) and source_type == "Cycling":
        return "Cycling"
    if source_type == "Cycling":
        return "Cycling"
    if re.search(r"\b(gran fondo|gfpr)\b", n):
        return "Cycling"
    if re.search(r"\bhyrox\b|obstacle|spartan|warrior", n):
        return "Obstacle/Fitness"
    if source_type == "Triathlon":
        return "Triathlon"
    return "Running"


def is_trail(name):
    return bool(re.search(r"\btrail|trialfesta|trailfesta|trailesta|off ?road\b", strip(name)))


def is_virtual(name):
    return bool(re.search(r"\bvirtual", strip(name)))


def dist_bucket(m, sport):
    if sport != "Running":
        return sport
    if m is None:
        return "Unknown"
    km = m / 1000
    if km < 1.5:
        return "Kids/<1.5K"
    if km < 4.5:
        return "<5K"
    if km <= 5.7:
        return "5K"
    if km < 9.5:
        return "6–9K"
    if km <= 10.6:
        return "10K"
    if km < 20.5:
        return "11–20K"
    if km <= 22:
        return "Half (21K)"
    if km < 41:
        return "22–41K"
    if km <= 43.5:
        return "Marathon (42K)"
    return "Ultra (43K+)"


_STOP = {"edicion", "ra", "da", "ta", "ma", "va", "era", "er", "the", "de", "del", "la", "el", "los", "las", "y",
         "and", "por", "en", "carrera", "run", "5k", "10k", "21k", "3k", "8k", "k", "pr", "puerto", "rico"}


def name_key(name):
    toks = [t for t in strip(name).split() if t not in _STOP and not re.fullmatch(r"\d+(ra|da|ta|ma|va|mo|vo|ro|do|to)?|20\d\d", t)]
    return set(toks)
