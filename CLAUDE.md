# Berry Blade (phone): notes for Claude

**Don't edit this repo by hand.** It is the phone build of the game in the private `berry-blade-game`
repo, rebuilt from it by `.claude/berry-tools/build_phone.py` (per its README) and published on GitHub Pages. Make changes
in `berry-blade-game`, then rebuild. The game is paused.

## Checks from a cloud session (Linux)

    for f in *.js models/*.js; do node --check "$f"; done

Then open `index.html` with Playwright (preinstalled in cloud sessions) to see it load.

## Stays on the Mac

Nothing needs the Mac. Blender models are made on the Mac and arrive here only through the rebuild.

Public repo: no personal files. Cloud sessions are the backup for when the Mac is off.
