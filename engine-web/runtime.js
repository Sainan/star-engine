const libpluto = window.libplutoWrapper(await window.libpluto());
libpluto.mod.FS.mkdir("engine-web");
libpluto.mod.FS.mkdir("game");
const tmpint = libpluto.malloc(4);
let L;
let interval;

async function fetch_to_emscripten(path)
{
	const data = new Uint8Array(await fetch(path).then(res => res.arrayBuffer()));
	const stream = libpluto.mod.FS.open(path, "w+");
	libpluto.mod.FS.write(stream, data, 0, data.length, 0);
	libpluto.mod.FS.close(stream);
}

function json_parse_without_erroring_for_stupid_reasons(text)
{
	text = text.replace(/("(?:\\.|[^"\\])*")|\/\/.*|\/\*[\s\S]*?\*\//g, (match, string) => string ?? " "); // Remove comments
	text = text.replace(/("(?:\\.|[^"\\])*")|,(?=\s*[}\]])/g, (match, string) => string ?? ""); // Remove trailing commas
	return JSON.parse(text);
}

window.start_game = async function()
{
	window.game_meta = json_parse_without_erroring_for_stupid_reasons(await (await fetch("game/meta.json")).text());
	if (window.game_meta.name) {
		document.querySelector("title").textContent = window.game_meta.name;
	}
	window.game_meta.entrypoint ??= "main.pluto";
	window.game_meta.initial_scripts ??= [];
	window.game_meta.input ??= {};

	L = libpluto.luaL_newstate();
	libpluto.luaL_openlibs(L);
	const promises = [
		//fetch_to_emscripten("engine-web/rasterfont.pluto"),
		fetch_to_emscripten("engine-web/api.pluto"),
	];
	if (!window.game_meta.initial_scripts.includes(window.game_meta.entrypoint)) {
		window.game_meta.initial_scripts.push(window.game_meta.entrypoint);
	}
	window.game_meta.initial_scripts.forEach(name => {
		promises.push(fetch_to_emscripten(`game/${name}`));
	});
	await Promise.all(promises);
	console.assert(libpluto.luaL_dofile(L, "engine-web/api.pluto") == libpluto.LUA_OK);
	const coro = libpluto.lua_newthread(L);
	console.assert(libpluto.luaL_loadfile(coro, `game/${window.game_meta.entrypoint}`) == libpluto.LUA_OK);
	let last_sprite_id = 0;
	const tick = function()
	{
		let nargs = 0;
		while (true)
		{
			if (libpluto.lua_resume(coro, L, nargs, tmpint) != libpluto.LUA_YIELD)
			{
				console.error(libpluto.lua_tostring(coro, -1));
				window.stop_game();
				return;
			}
			const nres = libpluto.mod.getValue(tmpint, "i32");
			if (nres == 0)
			{
				break;
			}
			//console.log(`game yielded for ${libpluto.lua_tostring(coro, -nres)}`);
			switch (libpluto.lua_tostring(coro, -nres))
			{
			case "viewport_size":
				{
					libpluto.lua_pop(coro, nres);
					libpluto.lua_pushinteger(coro, BigInt(document.documentElement.clientWidth));
					libpluto.lua_pushinteger(coro, BigInt(document.documentElement.clientHeight));
					nargs = 2;
				}
				break;

			case "new_sprite":
				{
					const img = document.createElement("img");
					img.src = libpluto.lua_tostring(coro, -1);
					img.id = `sprite-${++last_sprite_id}`;
					img.className = "sprite";
					document.querySelector("body").appendChild(img);

					if (last_sprite_id == 1)
					{
						document.getElementById("loading-text").style.display = "none";
					}

					libpluto.lua_pop(coro, nres);
					libpluto.lua_pushinteger(coro, BigInt(last_sprite_id));
					nargs = 1;
				}
				break;

			case "sprite_move":
				{
					const img = document.getElementById(`sprite-${libpluto.lua_tointeger(coro, -3)}`);
					let x = img.style.left ? parseInt(img.style.left.substr(0, img.style.left.length - 2)) : 0;
					let y = img.style.top ? parseInt(img.style.top.substr(0, img.style.top.length - 2)) : 0;
					img.style.left = (x + Number(libpluto.lua_tonumber(coro, -2))) + "px";
					img.style.top = (y + Number(libpluto.lua_tonumber(coro, -1))) + "px";

					libpluto.lua_pop(coro, nres);
					nargs = 0;
				}
				break;

			case "sprite_move_to":
				{
					const img = document.getElementById(`sprite-${libpluto.lua_tointeger(coro, -3)}`);
					img.style.left = Number(libpluto.lua_tonumber(coro, -2)) + "px";
					img.style.top = Number(libpluto.lua_tonumber(coro, -1)) + "px";
					libpluto.lua_pop(coro, nres);
					nargs = 0;
				}
				break

			case "sprite_set_z":
				{
					const img = document.getElementById(`sprite-${libpluto.lua_tointeger(coro, -2)}`);
					img.style.zIndex = libpluto.lua_tointeger(coro, -1);
					libpluto.lua_pop(coro, nres);
					nargs = 0;
				}
				break;

			case "delete_sprite":
				{
					const img = document.getElementById(`sprite-${libpluto.lua_tointeger(coro, -1)}`);
					img.parentNode.removeChild(img);
					libpluto.lua_pop(coro, nres);
					nargs = 0;
				}
				break;

			case "get_input_value":
				{
					const res = window.get_input_value(libpluto.lua_tostring(coro, -1));

					libpluto.lua_pop(coro, nres);
					libpluto.lua_pushnumber(coro, res);
					nargs = 1;
				}
				break;
			}
		}
		interval = requestAnimationFrame(tick);
	};
	//interval = setInterval(tick, 1000 / 60);
	interval = requestAnimationFrame(tick);
};

window.stop_game = function()
{
	//clearInterval(interval);
	cancelAnimationFrame(interval);
	libpluto.lua_close(L);
	document.querySelectorAll(".sprite").forEach(elm => { elm.parentNode.removeChild(elm); });
};

await window.start_game();

window.restart_game = async function()
{
	window.stop_game();
	await window.start_game();
};

if (window.star_dev)
{
	const ws = new WebSocket("/ws");
	ws.onmessage = function(e)
	{
		console.log(`${e.data} was modified, restarting game`);
		window.restart_game();
	};
}
