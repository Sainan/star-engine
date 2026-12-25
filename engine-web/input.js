//const spec = await (await fetch("game/input.json")).json();

const active_keys = new Set();

// https://w3c.github.io/gamepad/#remapping
const padButtons = {
	"ACT_DOWN": 0,
	"ACT_RIGHT": 1,
	"ACT_LEFT": 2,
	"ACT_UP": 3,
};
const padAxes = {
	"LSTICK.x": 0,
	"LSTICK.y": 1,
	"RSTICK.x": 2,
	"RSTICK.y": 3,
};

window.get_input_value = function(name)
{
	const spec = window.game_meta.input;
	if (spec[name].type == "axis")
	{
		const left_pressed = active_keys.has(spec[name].kbm[0]);
		const right_pressed = active_keys.has(spec[name].kbm[1]);
		if (left_pressed != right_pressed)
		{
			return left_pressed ? -1 : +1;
		}
		const gamepad = navigator.getGamepads()[0];
		if (gamepad)
		{
			return gamepad.axes[padAxes[spec[name].pad]];
		}
	}
	else
	{
		if (active_keys.has(spec[name].kbm))
		{
			return 1;
		}
		const gamepad = navigator.getGamepads()[0];
		if (gamepad)
		{
			return gamepad.buttons[padButtons[spec[name].pad]].value;
		}
	}
	return 0;
};

window.onkeydown = function(e)
{
	active_keys.add(e.key.toUpperCase());
};

window.onkeyup = function(e)
{
	active_keys.delete(e.key.toUpperCase());
};
