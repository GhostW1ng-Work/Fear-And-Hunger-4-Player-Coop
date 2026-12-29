"""Runs the co-op scenario tests (tests.js). Usage: python tests/run.py --online
Without --online, run the historical local multiplayer suite.
Needs: pip install mini-racer, and the game installed (see TERMINA_GAME in load.py).
Fear & Hunger 1: TERMINA_GAME=C:/Games/Fear1/www TEST_MAP=1
Exit code 1 if any scenario fails."""
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from load import load_ctx, read, GAME  # noqa: E402

source = read(os.path.join(HERE, 'tests.js'))
if '--online' in sys.argv:
    from online_scenarios import online_scenarios
    os.environ['WITH_NET'] = '1'
    source = online_scenarios(source)
ctx = load_ctx()
crashed = False
# TEST_MAP: mapa de pruebas (19 = vagones del tren en Termina)
TEST_MAP = int(os.environ.get('TEST_MAP', '19'))
ctx.eval('var __map = ' + read(GAME + '/data/Map%03d.json' % TEST_MAP) + '; __map.__id = %d;' % TEST_MAP)
# (Termina: los datos del final, para el final "The Broken Circle"; y la escena de Per'kele)
if os.path.exists(GAME + '/data/Map161.json'):
    ctx.eval('var __headCount = ' + read(GAME + '/data/Map161.json') + '; var __moonTower = ' + read(GAME + '/data/Map146.json') + ';')
if os.path.exists(GAME + '/data/Map014.json') and os.path.exists(GAME + '/data/Map161.json'):
    ctx.eval('var __train = ' + read(GAME + '/data/Map014.json') + ';')
ctx.eval('Graphics._width = 816; Graphics._height = 624; Graphics._boxWidth = 816; Graphics._boxHeight = 624;')
try:
    out = ctx.eval(source, timeout=120000)
except Exception as e:
    crashed = True
    lines = str(e).splitlines()
    # (la primera linea y la pila: el codigo de algunos plugins del juego es una linea enorme)
    print('EXC', lines[0][:300] if lines else '')
    print('\n'.join(ln[:200] for ln in lines[1:] if ln.strip().startswith('at '))[:3000])
    out = ctx.eval('__results.join(String.fromCharCode(10))')
print(out)
results = [line for line in out.splitlines() if line.startswith(('PASS', 'FAIL'))]
failed = [line for line in results if line.startswith('FAIL')]
print('\n%d passed, %d failed' % (len(results) - len(failed), len(failed)))
sys.exit(1 if crashed or failed or not results else 0)

