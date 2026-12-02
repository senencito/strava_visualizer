"""Build embed.html (paste into a Squarespace Code Block) and index.html (stand-alone page) from the sources."""
import pathlib
here = pathlib.Path(__file__).parent
src = (here / "dashboard.src.html").read_text(encoding="utf-8")
embed = src.replace("/*RUNTIME*/", (here / "runtime.js").read_text(encoding="utf-8")).replace("/*DASHBOARD_JS*/", (here / "dashboard.js").read_text(encoding="utf-8"))
(here / "embed.html").write_text(embed, encoding="utf-8")
page = ('<!doctype html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n'
        '<title>Puerto Rico race growth, 2023–2026</title>\n<style>body{margin:0}</style>\n</head>\n<body>\n' + embed + '\n</body>\n</html>\n')
(here / "index.html").write_text(page, encoding="utf-8")
print("embed.html", len(embed), "chars")
