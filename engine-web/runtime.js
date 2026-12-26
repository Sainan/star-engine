let libpluto, tmpint, L, interval;

function best_language_match(haystack, needle)
{
	// Direct match (e.g., en -> en)
	if (haystack.includes(needle))
	{
		return needle;
	}

	// Match base language (e.g., en-GB -> en)
	const base = needle.slice(0, 2);
	if (haystack.includes(base))
	{
		return base;
	}

	// Try for "en"
	if (needle != "en" && haystack.includes("en"))
	{
		return "en";
	}

	// I give up
	return haystack[0];
}

function makeColourFilter(colour)
{
	const red = colour >> 16;
	const green = (colour >> 8) & 0xff;
	const blue = colour & 0xff;
	const svg = `<svg xmlns="http://www.w3.org/2000/svg"><filter id="a"><feColorMatrix color-interpolation-filters="sRGB" in="SourceGraphic" type="matrix" values="${red / 255} 0 0 0 0 0 ${green / 255} 0 0 0 0 0 ${blue / 255} 0 0 0 0 0 1 0" /></filter></svg>`;
	return "url('data:image/svg+xml," + svg + "#a')";
}

window.start_game = async function()
{
	const promises = [];
	const files = {};
	if (!libpluto)
	{
		promises.push(window.libpluto().then(function(lib)
		{
			libpluto = window.libplutoWrapper(lib);
			libpluto.mod.FS.mkdir("engine-web");
			libpluto.mod.FS.mkdir("game");
			tmpint = libpluto.malloc(4);
		}));
	}
	promises.push(fetch("game/meta.json").then(res => res.json()).then(function(res)
	{
		window.game_meta = res;
		window.game_meta.entrypoint ??= "main.pluto";
		window.game_meta.initial_scripts ??= [];
		window.game_meta.input ??= {};

		const nested = [];

		if (!window.game_meta.initial_scripts.includes(window.game_meta.entrypoint))
		{
			window.game_meta.initial_scripts.push(window.game_meta.entrypoint);
		}
		for (const name of window.game_meta.initial_scripts)
		{
			nested.push(fetch(`game/${name}${window.star_dev ? `?${new Date().getTime()}` : ""}`).then(res => res.arrayBuffer()).then(function(ab)
			{
				files[`game/${name}`] = new Uint8Array(ab);
			}));
		}

		if (window.game_meta.lang_options)
		{
			window.game_lang = best_language_match(window.game_meta.lang_options, navigator.language);
			nested.push(fetch(`generated/${window.game_lang}.json`).then(res => res.json()).then(function(res)
			{
				window.lang_manifest = res;
			}));
		}

		return Promise.all(nested);
	}));
	promises.push(fetch(`engine-web/api.pluto${window.star_dev ? `?${new Date().getTime()}` : ""}`).then(res => res.arrayBuffer()).then(function(ab)
	{
		files["engine-web/api.pluto"] = new Uint8Array(ab);
	}));
	await Promise.all(promises);

	L = libpluto.luaL_newstate();
	libpluto.luaL_openlibs(L);
	for (const [path, data] of Object.entries(files))
	{
		const stream = libpluto.mod.FS.open(path, "w+");
		libpluto.mod.FS.write(stream, data, 0, data.length, 0);
		libpluto.mod.FS.close(stream);
	}
	console.assert(libpluto.luaL_dofile(L, "engine-web/api.pluto") == libpluto.LUA_OK);
	const coro = libpluto.lua_newthread(L);
	console.assert(libpluto.luaL_loadfile(coro, `game/${window.game_meta.entrypoint}`) == libpluto.LUA_OK);
	let last_drawable_id = 0;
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
					img.id = `drawable-${++last_drawable_id}`;
					img.className = "drawable";
					document.querySelector("body").appendChild(img);

					if (last_drawable_id == 1)
					{
						document.getElementById("loading-text").style.display = "none";
					}

					libpluto.lua_pop(coro, nres);
					libpluto.lua_pushinteger(coro, BigInt(last_drawable_id));
					nargs = 1;
				}
				break;

			case "text_measure":
				{
					const key = libpluto.lua_tostring(coro, -1);
					const [width, height] = window.lang_manifest[key];
					libpluto.lua_pop(coro, nres);
					libpluto.lua_pushinteger(coro, BigInt(width));
					libpluto.lua_pushinteger(coro, BigInt(height));
					nargs = 2;
				}
				break;

			case "new_text":
				{
					const key = libpluto.lua_tostring(coro, -3);
					const colour = libpluto.lua_tostring(coro, -2);
					const scale = libpluto.lua_tostring(coro, -1);

					const img = document.createElement("img");
					img.src = `generated/${window.game_lang}/${window.lang_manifest[key][2]}.png`;
					img.id = `drawable-${++last_drawable_id}`;
					img.className = "drawable text";
					img.style.filter = makeColourFilter(colour);
					img.style.zoom = scale;
					document.querySelector("body").appendChild(img);

					if (last_drawable_id == 1)
					{
						document.getElementById("loading-text").style.display = "none";
					}

					libpluto.lua_pop(coro, nres);
					libpluto.lua_pushinteger(coro, BigInt(last_drawable_id));
					nargs = 1;
				}
				break;

			case "drawable_move":
				{
					const img = document.getElementById(`drawable-${libpluto.lua_tointeger(coro, -3)}`);
					const x = img.style.left ? parseInt(img.style.left.substr(0, img.style.left.length - 2)) : 0;
					const y = img.style.top ? parseInt(img.style.top.substr(0, img.style.top.length - 2)) : 0;
					const zoom = img.style.zoom || 1;
					img.style.left = (x + Number(libpluto.lua_tonumber(coro, -2)) / zoom) + "px";
					img.style.top = (y + Number(libpluto.lua_tonumber(coro, -1)) / zoom) + "px";

					libpluto.lua_pop(coro, nres);
					nargs = 0;
				}
				break;

			case "drawable_move_to":
				{
					const img = document.getElementById(`drawable-${libpluto.lua_tointeger(coro, -3)}`);
					const zoom = img.style.zoom || 1;
					img.style.left = Number(libpluto.lua_tonumber(coro, -2)) / zoom + "px";
					img.style.top = Number(libpluto.lua_tonumber(coro, -1)) / zoom + "px";
					libpluto.lua_pop(coro, nres);
					nargs = 0;
				}
				break;

			case "drawable_set_z":
				{
					const img = document.getElementById(`drawable-${libpluto.lua_tointeger(coro, -2)}`);
					img.style.zIndex = libpluto.lua_tointeger(coro, -1);
					libpluto.lua_pop(coro, nres);
					nargs = 0;
				}
				break;

			case "delete_drawable":
				{
					const img = document.getElementById(`drawable-${libpluto.lua_tointeger(coro, -1)}`);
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
	document.querySelectorAll(".drawable").forEach(elm => { elm.parentNode.removeChild(elm); });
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
