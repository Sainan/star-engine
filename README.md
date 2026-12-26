# Star Engine

Write 2D games using [Pluto](https://pluto-lang.org/).

## Features

- Develop and publish on the web and on Windows
- Keyboard & gamepad input

## Game project files

### package.json

First, star-engine is declared as a dependency, with a relative path, e.g.:

```json
{
  "dependencies": {
    "star-engine": "file:.."
  }
}
```

Then, with the following scripts, we can invoke star with `npm run dev`, etc.

```json
{
  // ...
  "scripts": {
    "dev": "star dev",
    "dev:win": "star dev --win",
    "build": "star build",
    "build:win": "star build --win"
  }
}
```

### meta.json

This file is required for game metadata, although all fields in it are optional:

- `name`
- `loading_text` (only used by the web frontend and only in the build/not in dev)
- `initial_scripts` — Pluto scripts loaded into the environment (defaults to \[entrypoint\])
- `entrypoint` — the Pluto script that will be invoked to start the game (defaults to main.pluto)
- `input` — an object with input names as keys and typed objects as values
  - if `"type"` is `"axis"`: field `"kbm"` is an array of 2 strings for keys to press for -1 and +1 respectively. field `"pad"` is a single string with e.g. `LSTICK.x` for left to right on the left joystick.
  - if `"type"` is `"button"`: field `"kbm"` is a string with the key to press. field `"pad"` is a string with the button to press, e.g. `ACT_DOWN` for the south action button (A for generics, B for Nintendo, X for Sony)
- `strings_folder` — folder with a [.cat.txt](https://github.com/calamity-inc/Soup/blob/senpai/docs/user/cat.md) file for each supported language

## Pluto API

- `yield: () -> ()`
- `viewport_size: () -> (width, height)`
- `new_sprite: (path) -> (drawable_id)`
- `text_measure: (key) -> (width, height)`
- `new_text: (key, colour, scale) -> (drawable_id)`
- `drawable_move: (drawable_id, xd, yd) -> ()`
- `drawable_move_to: (drawable_id, x, y) -> ()`
- `drawable_set_z: (drawable_id, z) -> ()`
- `delete_drawable: (drawable_id) -> ()`
- `get_input_value: (name) -> ()`
