"""Serveur local de la maquette Carte PMR (aucune dépendance).

    python tools/serve.py            ->  http://localhost:8788
    python tools/serve.py 9000       ->  autre port

Sous Windows, le serveur Python standard peut annoncer les .js en text/plain
(registre), ce qui bloque les modules ES : on force ici les bons types MIME.
"""
import functools
import http.server
import os
import sys

RACINE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "site")
PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 8788

TYPES = {
    ".js": "text/javascript; charset=utf-8",
    ".mjs": "text/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".html": "text/html; charset=utf-8",
    ".svg": "image/svg+xml",
    ".glb": "model/gltf-binary",
    ".gltf": "model/gltf+json",
    ".webp": "image/webp",
    ".wasm": "application/wasm",
}


class Handler(http.server.SimpleHTTPRequestHandler):
    extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map, **TYPES}

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def log_message(self, fmt, *args):
        if args and str(args[1]).startswith(("4", "5")):
            super().log_message(fmt, *args)


if __name__ == "__main__":
    handler = functools.partial(Handler, directory=os.path.normpath(RACINE))
    with http.server.ThreadingHTTPServer(("127.0.0.1", PORT), handler) as srv:
        print(f"Carte PMR : http://localhost:{PORT}  (Ctrl+C pour arrêter)")
        srv.serve_forever()
