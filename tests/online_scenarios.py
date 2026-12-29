"""Online setup for the engine scenarios shared with the legacy local suite."""


def online_scenarios(source):
    def section(first, last, offset=0):
        begin = source.index(first, offset)
        return source[begin:source.index(last, begin)]

    # Joining by keyboard, assigning gamepads and local camera options were removed.
    # Restore four players as a network host does, then run the network turn tests.
    setup = """
$gameParty._actors = [1,3,4,5];
CoopNet.active = true;
CoopNet.players = [1,2,3,4];
CoopLocal.forceRestore([2,3,4], {2:3,3:4,4:5});
frame(); frame();
check('network restored players', CoopLocal.allPlayers().length === 4, CoopLocal.allPlayers().length);
var battle = Object.create(Scene_Battle.prototype);
SceneManager._scene = battle;
BattleManager._phase = 'input';
"""
    # T31+ expect the visible party left by T18, the headless windows from T22,
    # three party slots and no live network match during story and PvP tests.
    reset = """
BattleManager._phase = '';
SceneManager._scene = scene;
frame();
CoopNet.active = false;
scene.coopRemovePlayer(4);
$gameParty._actors = [1,3,4];
$gamePlayer.setTransparent(false);
frame();
"""
    return ''.join([
        source[:source.index('// --- T1:')],
        setup,
        section('BattleManager._actorIndex = 2;', '// Bloq Num apagado', source.index('T5f P1 turn')),
        reset,
        section('    Scene_Base.prototype.createWindowLayer =', '    var assignScene = new Scene_CoopAssign()'),
        source[source.index('// --- T31:'):],
    ])

