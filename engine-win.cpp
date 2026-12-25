#include <iostream>
#include <unordered_map>

#include <ACanvas.hpp>
#include <DigitalKeyboard.hpp>
#include <FileReader.hpp>
#include <json.hpp>
#include <os.hpp>
#include <RenderTarget.hpp>
#include <string.hpp>
#include <UniquePtr.hpp>
#include <Window.hpp>

#include <lua.hpp>

using namespace soup;

static lua_Integer last_sprite_id = 0;

struct Drawable
{
	enum Type : uint8_t
	{
		kSprite,
	};

	const lua_Integer id;
	lua_Number x = 0;
	lua_Number y = 0;
	uint32_t z = 0;
	const Type type;

	Drawable(Type type) noexcept
		: id(++last_sprite_id), type(type)
	{
	}

	virtual ~Drawable() = default;
};

struct Sprite : public Drawable
{
	ACanvas c;

	Sprite(const std::string& path)
		: Drawable(kSprite)
	{
		FileReader fr(path);
		c = ACanvas::fromPng(fr);
	}
};

static std::vector<soup::UniquePtr<Drawable>> drawables{};
static bool need_redraw = false;

static Drawable* drawable_by_id(lua_Integer id)
{
	for (const auto& d : drawables)
	{
		if (d->id == id)
		{
			return d.get();
		}
	}
	return nullptr;
}

struct NamedInput
{
	enum Type : uint8_t
	{
		kAxis,
		kButton
	};

	Type type;
	soup::Key kbm = soup::KEY_NONE;
	soup::Key kbm2 = soup::KEY_NONE; // for kAxis
	// TODO: Gamepad support
};
static std::unordered_map<std::string, NamedInput> input_spec;
static DigitalKeyboard kbd;

static lua_Number get_input_value(const std::string& name)
{
	if (auto e = input_spec.find(name); e != input_spec.end())
	{
		if (e->second.type == NamedInput::kAxis)
		{
			const bool left_pressed = kbd.keys[e->second.kbm];
			const bool right_pressed = kbd.keys[e->second.kbm2];
			if (left_pressed != right_pressed)
			{
				return left_pressed ? -1.0 : 1.0;
			}
			return 0.0;
		}
		return kbd.keys[e->second.kbm] ? 1.0 : 0.0;
	}
	return 0.0;
}

static Window w;

int main()
{
	std::filesystem::current_path("example-game"); // TODO

	auto L = luaL_newstate();
	luaL_openlibs(L);
	luaL_dostring(L, "yield = coroutine.yield");
	lua_register(L, "viewport_size", ([](lua_State* L)
	{
		const auto [width, height] = w.getSize();
		lua_pushinteger(L, width);
		lua_pushinteger(L, height);
		return 2;
	}));
	lua_register(L, "new_sprite", [](lua_State* L)
	{
		auto path = lua_tostring(L, -1);
		const auto& d = drawables.emplace_back(soup::make_unique<Sprite>(path));
		lua_pushinteger(L, d->id);
		//std::cout << "new_sprite: loaded " << path << ": " << static_cast<Sprite*>(d.get())->c.width << "x" << static_cast<Sprite*>(d.get())->c.height << " pixels\n";
		need_redraw = true;
		return 1;
	});
	/*lua_register(L, "new_text", [](lua_State* L)
	{
		// TODO
		return 0;
	});*/
	lua_register(L, "drawable_move", [](lua_State* L)
	{
		if (auto d = drawable_by_id(luaL_checkinteger(L, 1)))
		{
			const auto x = luaL_checknumber(L, 2);
			const auto y = luaL_checknumber(L, 3);
			if (x || y)
			{
				d->x += x;
				d->y += y;
				need_redraw = true;
			}
		}
		return 0;
	});
	lua_register(L, "drawable_move_to", [](lua_State* L)
	{
		if (auto d = drawable_by_id(luaL_checkinteger(L, 1)))
		{
			const auto x = luaL_checknumber(L, 2);
			const auto y = luaL_checknumber(L, 3);
			if (x != d->x || y != d->y)
			{
				d->x = x;
				d->y = y;
				need_redraw = true;
			}
		}
		return 0;
	});
	lua_register(L, "drawable_set_z", [](lua_State* L)
	{
		if (auto d = drawable_by_id(luaL_checkinteger(L, 1)))
		{
			const uint32_t z = luaL_checkinteger(L, 2);
			if (z != d->z)
			{
				d->z = z;
				std::sort(drawables.begin(), drawables.end(), [](const soup::UniquePtr<Drawable>& a, const soup::UniquePtr<Drawable>& b)
				{
					return (a->z != b->z) ? (a->z < b->z) : (a->id < b->id);
				});
				need_redraw = true;
			}
		}
		return 0;
	});
	lua_register(L, "delete_drawable", [](lua_State* L)
	{
		const auto id = luaL_checkinteger(L, 1);
		for (auto it = drawables.begin(); it != drawables.end(); ++it)
		{
			if ((*it)->id == id)
			{
				drawables.erase(it);
				break;
			}
		}
		return 0;
	});
	lua_register(L, "get_input_value", [](lua_State* L)
	{
		lua_pushnumber(L, get_input_value(pluto_checkstring(L, 1)));
		return 1;
	});

	auto pjMeta = json::decode(string::fromFile("meta.json"));
	auto& jMeta = pjMeta->asObj();
	const char* name = "Star Engine Web Frontend";
	if (auto pjName = jMeta.find("name"))
	{
		name = pjName->asStr().value.c_str();
	}
	if (auto pjInput = jMeta.find("input"))
	{
		auto& jInput = pjInput->asObj();
		for (auto& e : jInput)
		{
			NamedInput& ni = input_spec.emplace(e.first->asStr(), NamedInput{
				e.second->asObj().at("type").asStr() == "axis" ? NamedInput::kAxis : NamedInput::kButton
			}).first->second;
			if (ni.type == NamedInput::kAxis)
			{
				auto& jKbm = e.second->asObj().at("kbm").asArr().at(0).asStr();
				auto& jKbm2 = e.second->asObj().at("kbm").asArr().at(1).asStr();
				ni.kbm = string_to_soup_key(jKbm.data(), jKbm.size());
				ni.kbm2 = string_to_soup_key(jKbm2.data(), jKbm2.size());
				SOUP_ASSERT(ni.kbm != soup::KEY_NONE);
				SOUP_ASSERT(ni.kbm2 != soup::KEY_NONE);
			}
			else
			{
				auto& jKbm = e.second->asObj().at("kbm").asStr();
				ni.kbm = string_to_soup_key(jKbm.data(), jKbm.size());
				SOUP_ASSERT(ni.kbm != soup::KEY_NONE);
			}
		}
	}
	const char* entrypoint = "main.pluto";
	if (auto pjEntrypoint = jMeta.find("entrypoint"))
	{
		entrypoint = pjEntrypoint->asStr().value.c_str();
	}

	const auto coro = lua_newthread(L);
	if (luaL_loadfile(coro, entrypoint) != LUA_OK)
	{
		std::cout << lua_tostring(L, -1);
		return 1;
	}

	unsigned int width = 1920;
	unsigned int height = 1080;
	if (MONITORINFO mi = { sizeof(mi) }; GetMonitorInfo(MonitorFromPoint(POINT{ 0, 0 }, MONITOR_DEFAULTTOPRIMARY), &mi))
	{
		width = mi.rcMonitor.right  - mi.rcMonitor.left;
		height = mi.rcMonitor.bottom - mi.rcMonitor.top;
	}
	w = Window::create(name, width, height);
	w.setResizable(true);
	w.setDrawFunc([](Window, RenderTarget& rt)
	{
		for (const auto& d : drawables)
		{
			if (d->type == Drawable::kSprite)
			{
				rt.drawCanvas(static_cast<unsigned int>(d->x), static_cast<unsigned int>(d->y), static_cast<Sprite*>(d.get())->c);
			}
		}
	});
	pjMeta.reset(); // no longer need 'jMeta', 'name' or 'entrypoint'; release underlying allocations
	while (Window::tickMessages())
	{
		kbd.update();

		int nres;
		if (lua_resume(coro, L, 0, &nres) != LUA_YIELD)
		{
			std::cout << lua_tostring(coro, -1);
			return 1;
		}
		if (need_redraw)
		{
			need_redraw = false;
			//std::cout << "redrawing\n";
			w.redraw();
			if (!Window::tickMessages())
			{
				break;
			}
		}
		os::sleep(1000 / 60); // would need fastSleep for >60 FPS
	}
	return 0;
}
