#!/usr/bin/env python3
"""Pack the plugin for the Elgato app: build.py <output folder>"""
import json, sys, uuid, zipfile
from pathlib import Path
here = Path(__file__).resolve().parent
top = here.parent
out = Path(sys.argv[1]); out.mkdir(parents=True, exist_ok=True)
ID = 'com.kgee.live'
fixed = lambda name: str(uuid.uuid5(uuid.NAMESPACE_DNS, f'{ID}.{name}'))

def profile(path):  # one page of 15 identical keys; the plugin decides what each one is
    page, empty, root = fixed('page'), fixed('default'), fixed('profile').upper()
    actions = {f'{c},{r}': {'ActionID': fixed(f'key{c}{r}'), 'LinkedTitle': True, 'Name': 'Live key', 'Plugin': {'Name': 'Live keys', 'UUID': ID, 'Version': '1.0.0.0'},
        'Resources': None, 'Settings': {}, 'State': 0, 'States': [{}], 'UUID': f'{ID}.key'} for r in range(3) for c in range(5)}
    sheet = lambda a: json.dumps({'Controllers': [{'Actions': a, 'Type': 'Keypad'}], 'Icon': '', 'Name': ''})
    with zipfile.ZipFile(path, 'w', zipfile.ZIP_DEFLATED) as z:
        z.writestr(f'{root}.sdProfile/manifest.json', json.dumps({'Device': {'Model': '20GBA9901', 'UUID': ''}, 'Name': 'Live keys',
            'Pages': {'Current': page, 'Default': empty, 'Pages': [page]}, 'Version': '3.0'}))
        z.writestr(f'{root}.sdProfile/Profiles/{page.upper()}/manifest.json', sheet(actions))
        z.writestr(f'{root}.sdProfile/Profiles/{empty.upper()}/manifest.json', sheet(None))

profile(out / 'Live keys.streamDeckProfile')
files = {'manifest.json': here / 'manifest.json', 'plugin.mjs': here / 'plugin.mjs', 'layout.json': here / 'layout.json', 'state.mjs': top / 'plugin/state.mjs',
    'Live keys.streamDeckProfile': out / 'Live keys.streamDeckProfile'}
files |= {f'icons/{p.name}': p for p in (top / 'icons').glob('*.png')}
files |= {f'icons/{p.name}': p for p in (here / 'icons').iterdir() if p.suffix in ('.png', '.svg')}
with zipfile.ZipFile(out / f'{ID}.streamDeckPlugin', 'w', zipfile.ZIP_DEFLATED) as z:
    for name, p in files.items(): z.write(p, f'{ID}.sdPlugin/{name}')
